use crate::models::{
    AiConfig, AiProvider, AnnualRecapCache, AuditLabel, ChatMessage, CheckInAnswers, CycleData,
    DailyAudit, Mood, TraceEntry,
};
use crate::storage::format_cycle_label;
use chrono::Local;
use reqwest::Client;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::time::Duration;

const REQUEST_TIMEOUT_SECS: u64 = 25;

#[derive(Debug, Deserialize)]
struct RawDailyAudit {
    level: u8,
    #[allow(dead_code)]
    label: Option<String>,
    summary: String,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    mood: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawRecap {
    growth_comparison: String,
    persona_title: String,
    closing_note: String,
}

fn provider_name(provider: AiProvider) -> &'static str {
    match provider {
        AiProvider::Gemini => "Gemini",
        AiProvider::Groq => "Groq",
        AiProvider::Openrouter => "OpenRouter",
    }
}

fn default_model(provider: AiProvider) -> &'static str {
    match provider {
        AiProvider::Gemini => "gemini-3.5-flash-lite",
        AiProvider::Groq => "llama-3.3-70b-versatile",
        AiProvider::Openrouter => "meta-llama/llama-3.3-70b-instruct:free",
    }
}

fn resolved_model(ai: &AiConfig) -> String {
    let trimmed = ai.model.trim();
    let normalized = match ai.provider {
        AiProvider::Gemini => trimmed.strip_prefix("models/").unwrap_or(trimmed).trim(),
        AiProvider::Groq | AiProvider::Openrouter => trimmed,
    };
    if normalized.is_empty() {
        default_model(ai.provider).to_string()
    } else {
        normalized.to_string()
    }
}

fn label_for_level(level: u8) -> AuditLabel {
    match level {
        1 => AuditLabel::Low,
        2 => AuditLabel::Medium,
        _ => AuditLabel::Optimal,
    }
}

fn strip_em_dashes(text: &str) -> String {
    text.replace('\u{2014}', ", ").trim().to_string()
}

fn parse_mood(raw: Option<&str>) -> Mood {
    match raw.unwrap_or("").trim().to_lowercase().as_str() {
        "flow" => Mood::Flow,
        "chill" => Mood::Chill,
        "tired" => Mood::Tired,
        _ => Mood::Focused,
    }
}

fn normalize_ai_tags(raw: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in raw {
        let cleaned: String = item
            .trim()
            .trim_start_matches('#')
            .to_lowercase()
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
            .take(24)
            .collect();
        if cleaned.is_empty() {
            continue;
        }
        let tag = format!("#{cleaned}");
        if seen.insert(tag.clone()) {
            out.push(tag);
            if out.len() >= 6 {
                break;
            }
        }
    }
    out
}

pub fn extract_json_object(raw: &str) -> Result<&str, String> {
    let trimmed = raw.trim();
    let unfenced = if let Some(rest) = trimmed.strip_prefix("```") {
        let body = rest
            .strip_prefix("json")
            .or_else(|| rest.strip_prefix("JSON"))
            .unwrap_or(rest);
        body.trim().strip_suffix("```").unwrap_or(body).trim()
    } else {
        trimmed
    };

    let start = unfenced
        .find('{')
        .ok_or_else(|| "AI returned an unreadable response format.".to_string())?;
    let end = unfenced
        .rfind('}')
        .ok_or_else(|| "AI returned an unreadable response format.".to_string())?;
    if end < start {
        return Err("AI returned an unreadable response format.".to_string());
    }
    Ok(&unfenced[start..=end])
}

pub fn parse_daily_audit_json(
    raw: &str,
    provider: AiProvider,
    answers: CheckInAnswers,
) -> Result<DailyAudit, String> {
    let json_slice = extract_json_object(raw)?;
    let parsed: RawDailyAudit = serde_json::from_str(json_slice)
        .map_err(|_| "AI returned an unreadable response format.".to_string())?;

    if !(1..=3).contains(&parsed.level) {
        return Err("AI returned an out-of-range level (expected 1, 2, or 3).".to_string());
    }

    let summary = strip_em_dashes(&parsed.summary);
    if summary.is_empty() {
        return Err("AI returned an empty summary.".to_string());
    }

    Ok(DailyAudit {
        level: parsed.level,
        label: label_for_level(parsed.level),
        summary,
        tags: normalize_ai_tags(parsed.tags),
        mood: parse_mood(parsed.mood.as_deref()),
        source: "ai".to_string(),
        provider: Some(provider),
        created_at: Local::now().to_rfc3339(),
        answers,
    })
}

pub fn parse_recap_json(raw: &str, cycle_id: &str) -> Result<AnnualRecapCache, String> {
    let json_slice = extract_json_object(raw)?;
    let parsed: RawRecap = serde_json::from_str(json_slice)
        .map_err(|_| "AI returned an unreadable recap format.".to_string())?;

    let growth = strip_em_dashes(&parsed.growth_comparison);
    let title = strip_em_dashes(&parsed.persona_title);
    let closing = strip_em_dashes(&parsed.closing_note);
    if growth.is_empty() || title.is_empty() || closing.is_empty() {
        return Err("AI returned incomplete recap fields.".to_string());
    }

    Ok(AnnualRecapCache {
        cycle_id: cycle_id.to_string(),
        generated_at: Local::now().to_rfc3339(),
        growth_comparison: growth,
        persona_title: title,
        closing_note: closing,
        source: "ai".to_string(),
    })
}

fn is_indonesian(language: Option<&str>) -> bool {
    matches!(language.map(str::trim), Some(lang) if lang.eq_ignore_ascii_case("id"))
}

pub fn build_offline_audit(
    answers: &CheckInAnswers,
    existing_traces: &[TraceEntry],
    existing_chat: &[ChatMessage],
    manual_level: Option<u8>,
    existing_manual: Option<u8>,
    language: Option<&str>,
) -> DailyAudit {
    let is_id = is_indonesian(language);
    let user_chat_msgs: Vec<&ChatMessage> = existing_chat
        .iter()
        .filter(|m| m.role == "user" && !m.content.trim().is_empty())
        .collect();
    let response_scores: Vec<u8> = answers
        .responses
        .iter()
        .filter(|r| !r.answer.trim().is_empty())
        .filter_map(|r| r.score)
        .filter(|s| (1..=3).contains(s))
        .collect();
    let response_level = if response_scores.is_empty() {
        None
    } else {
        let sum: u32 = response_scores.iter().map(|s| u32::from(*s)).sum();
        let avg = (sum as f32) / (response_scores.len() as f32);
        Some(avg.round().clamp(1.0, 3.0) as u8)
    };

    let activity_count = existing_traces.len() + user_chat_msgs.len();
    let level = manual_level
        .or(response_level)
        .or(existing_manual)
        .filter(|v| (1..=3).contains(v))
        .unwrap_or_else(|| match activity_count {
            0 => 2,
            1 => 1,
            2 => 2,
            _ => 3,
        });

    let answered_pairs: Vec<(String, String, bool)> = answers
        .responses
        .iter()
        .filter_map(|r| {
            let q = strip_em_dashes(&r.question);
            let a = strip_em_dashes(&r.answer);
            if q.is_empty() || a.is_empty() {
                None
            } else {
                Some((q, a, r.score.is_none()))
            }
        })
        .collect();

    let acc = strip_em_dashes(&answers.accomplished);
    let vibe = strip_em_dashes(&answers.overall_vibe);
    let sleep = strip_em_dashes(&answers.sleep);
    let nutrition = strip_em_dashes(&answers.nutrition);
    let has_template = !acc.is_empty()
        || !vibe.is_empty()
        || !sleep.is_empty()
        || !nutrition.is_empty();

    let mut summary = if !answered_pairs.is_empty() {
        // Feature free-text answers first so written reflections are never truncated by choice items.
        let mut prioritized: Vec<&(String, String, bool)> =
            answered_pairs.iter().filter(|(_, _, is_text)| *is_text).collect();
        prioritized.extend(answered_pairs.iter().filter(|(_, _, is_text)| !*is_text));
        let parts: Vec<String> = prioritized
            .into_iter()
            .take(4)
            .map(|(q, a, _)| {
                let short_a: String = a.chars().take(80).collect();
                format!("{q} {short_a}")
            })
            .collect();
        if is_id {
            format!("Check-in offline tersimpan. {}.", parts.join(" | "))
        } else {
            format!("Saved offline check-in. {}.", parts.join(" | "))
        }
    } else if !acc.is_empty() && !vibe.is_empty() {
        let short_acc: String = acc.chars().take(120).collect();
        let short_vibe: String = vibe.chars().take(80).collect();
        if is_id {
            format!("Dikerjakan: {short_acc}. Check-in harian: {short_vibe}.")
        } else {
            format!("Worked on: {short_acc}. Day check-in: {short_vibe}.")
        }
    } else if !acc.is_empty() {
        let short_acc: String = acc.chars().take(160).collect();
        if is_id {
            format!("Check-in offline tersimpan. Dikerjakan: {short_acc}.")
        } else {
            format!("Saved offline check-in. Worked on: {short_acc}.")
        }
    } else if has_template {
        let mut parts = Vec::new();
        if !vibe.is_empty() {
            parts.push(if is_id {
                format!("Keseluruhan: {vibe}")
            } else {
                format!("Overall: {vibe}")
            });
        }
        if !sleep.is_empty() {
            parts.push(if is_id {
                format!("Tidur: {sleep}")
            } else {
                format!("Sleep: {sleep}")
            });
        }
        if !nutrition.is_empty() {
            parts.push(if is_id {
                format!("Makan: {nutrition}")
            } else {
                format!("Meals: {nutrition}")
            });
        }
        if is_id {
            format!("Check-in template offline tersimpan. {}.", parts.join(". "))
        } else {
            format!("Saved offline template check-in. {}.", parts.join(". "))
        }
    } else if !existing_traces.is_empty() {
        let count = existing_traces.len();
        let noun = if count == 1 { "trace" } else { "traces" };
        let snippet: String = existing_traces
            .last()
            .map(|t| strip_em_dashes(&t.content).chars().take(120).collect())
            .unwrap_or_default();
        if is_id {
            if snippet.is_empty() {
                format!("Audit offline dari {count} jejak yang dicatat hari ini.")
            } else {
                format!("Audit offline dari {count} jejak hari ini. Catatan terbaru: {snippet}.")
            }
        } else if snippet.is_empty() {
            format!("Offline audit from {count} {noun} logged today.")
        } else {
            format!("Offline audit from {count} {noun} today. Latest note: {snippet}.")
        }
    } else if !user_chat_msgs.is_empty() {
        let count = user_chat_msgs.len();
        let noun = if count == 1 { "chat note" } else { "chat notes" };
        let snippet: String = user_chat_msgs
            .last()
            .map(|m| strip_em_dashes(&m.content).chars().take(120).collect())
            .unwrap_or_default();
        if is_id {
            format!("Audit offline dari {count} catatan obrolan hari ini. Terbaru: {snippet}.")
        } else {
            format!("Offline audit from {count} {noun} today. Latest: {snippet}.")
        }
    } else if is_id {
        "Check-in offline tersimpan secara lokal tanpa penilaian AI.".to_string()
    } else {
        "Saved offline check-in locally without AI scoring.".to_string()
    };

    if !user_chat_msgs.is_empty() && (!answered_pairs.is_empty() || has_template || !existing_traces.is_empty()) {
        let snippet: String = user_chat_msgs
            .last()
            .map(|m| strip_em_dashes(&m.content).chars().take(120).collect())
            .unwrap_or_default();
        if !snippet.is_empty() {
            if is_id {
                summary.push_str(&format!(" Catatan obrolan: {snippet}."));
            } else {
                summary.push_str(&format!(" Chat note: {snippet}."));
            }
        }
    }

    let mut tag_pool = Vec::new();
    let mut mood = Mood::Focused;
    for trace in existing_traces {
        for tag in &trace.tags {
            tag_pool.push(tag.clone());
        }
        if let Some(m) = trace.mood {
            mood = m;
        }
    }

    DailyAudit {
        level,
        label: label_for_level(level),
        summary,
        tags: normalize_ai_tags(tag_pool),
        mood,
        source: "offline".to_string(),
        provider: None,
        created_at: Local::now().to_rfc3339(),
        answers: answers.clone(),
    }
}

pub fn build_offline_recap(cycle: &CycleData) -> AnnualRecapCache {
    let active_days = cycle
        .days
        .values()
        .filter(|d| {
            !d.traces.is_empty()
                || !d.chat_messages.is_empty()
                || d.audit.is_some()
                || d.manual_level.is_some()
        })
        .count();
    let total_traces: usize = cycle.days.values().map(|d| d.traces.len()).sum();
    let highlights: usize = cycle
        .days
        .values()
        .flat_map(|d| d.traces.iter())
        .filter(|t| t.highlighted)
        .count();

    let mut counts: HashMap<String, usize> = HashMap::new();
    for day in cycle.days.values() {
        for trace in &day.traces {
            for tag in &trace.tags {
                *counts.entry(tag.clone()).or_insert(0) += 1;
            }
        }
    }
    let top_tag = counts
        .into_iter()
        .max_by(|a, b| a.1.cmp(&b.1).then_with(|| b.0.cmp(&a.0)))
        .map(|(tag, _)| tag);

    let tag_phrase = top_tag
        .as_deref()
        .map(|t| format!(" Most frequent tag: {t}."))
        .unwrap_or_default();

    let cycle_label = format_cycle_label(&cycle.start_date, &cycle.end_date);

    AnnualRecapCache {
        cycle_id: cycle.cycle_id.clone(),
        generated_at: Local::now().to_rfc3339(),
        growth_comparison: format!(
            "Offline summary for {}: {} active days recorded with {} traces and {} pinned highlights.{} Add a BYOK API key in Settings to generate an AI comparison of early-cycle vs late-cycle entries.",
            cycle_label, active_days, total_traces, highlights, tag_phrase
        ),
        persona_title: "Local Archivist".to_string(),
        closing_note: format!(
            "You kept {} days on record during {}. Every entry remains saved locally on your computer.",
            active_days, cycle_label
        ),
        source: "offline".to_string(),
    }
}

fn build_client() -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))
}

fn redact_and_clean(text: &str, api_key: &str) -> String {
    let without_key = if !api_key.is_empty() && text.contains(api_key) {
        text.replace(api_key, "[REDACTED]")
    } else {
        text.to_string()
    };
    let collapsed = without_key.split_whitespace().collect::<Vec<_>>().join(" ");
    strip_em_dashes(&collapsed)
}

fn extract_provider_error_detail(body: &str) -> Option<String> {
    let trimmed = body.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
        let candidate = val
            .pointer("/error/message")
            .and_then(Value::as_str)
            .or_else(|| val.pointer("/0/error/message").and_then(Value::as_str))
            .or_else(|| val.pointer("/error").and_then(Value::as_str))
            .or_else(|| val.pointer("/message").and_then(Value::as_str));
        if let Some(msg) = candidate {
            let clean = msg.trim();
            if !clean.is_empty() {
                return Some(clean.chars().take(260).collect());
            }
        }
    }
    if trimmed.starts_with('<') {
        return None;
    }
    Some(trimmed.chars().take(220).collect())
}

fn format_http_error(
    provider: AiProvider,
    model: &str,
    status: reqwest::StatusCode,
    body: &str,
    api_key: &str,
) -> String {
    let name = provider_name(provider);
    let code = status.as_u16();
    if let Some(detail) = extract_provider_error_detail(body) {
        let clean = redact_and_clean(&detail, api_key);
        if !clean.is_empty() {
            return format!("{name} HTTP {code}: {clean}");
        }
    }
    match code {
        401 | 403 => format!("{name} HTTP {code}: Invalid API key or unauthorized."),
        404 => format!("{name} HTTP {code}: Model '{model}' was not found."),
        429 => format!("{name} HTTP {code}: Rate limit or quota exceeded."),
        _ => {
            let reason = status.canonical_reason().unwrap_or("Request failed");
            format!("{name} HTTP {code} ({reason}).")
        }
    }
}

fn format_reqwest_error(provider: AiProvider, err: reqwest::Error, api_key: &str) -> String {
    let name = provider_name(provider);
    let kind = if err.is_timeout() {
        "Request timed out"
    } else if err.is_connect() {
        "Connection failed"
    } else {
        "Network/TLS error"
    };
    let detail = redact_and_clean(&err.without_url().to_string(), api_key);
    if detail.is_empty() {
        format!("{kind} reaching {name}.")
    } else {
        format!("{kind} reaching {name}: {detail}")
    }
}

async fn send_prompt(
    ai: &AiConfig,
    system_prompt: &str,
    user_prompt: &str,
    force_json: bool,
) -> Result<String, String> {
    let api_key = ai.api_key.trim();
    if api_key.is_empty() {
        return Err("No API key provided. Paste your API key before testing.".to_string());
    }
    let model = resolved_model(ai);
    let client = build_client()?;
    let name = provider_name(ai.provider);
    let sys_trimmed = system_prompt.trim();

    let resp = match ai.provider {
        AiProvider::Gemini => {
            let url = format!(
                "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
            );
            let mut body = json!({
                "contents": [
                    {
                        "parts": [{ "text": user_prompt }]
                    }
                ]
            });
            if !sys_trimmed.is_empty() {
                body["system_instruction"] = json!({
                    "parts": [{ "text": sys_trimmed }]
                });
            }
            if force_json {
                body["generationConfig"] = json!({
                    "temperature": 0.2,
                    "responseMimeType": "application/json"
                });
            }
            client
                .post(url)
                .query(&[("key", api_key)])
                .header("x-goog-api-key", api_key)
                .json(&body)
                .send()
                .await
        }
        AiProvider::Groq => {
            let messages = if sys_trimmed.is_empty() {
                json!([{ "role": "user", "content": user_prompt }])
            } else {
                json!([
                    { "role": "system", "content": sys_trimmed },
                    { "role": "user", "content": user_prompt }
                ])
            };
            let mut body = json!({
                "model": model,
                "messages": messages,
                "temperature": 0.2
            });
            if force_json {
                body["response_format"] = json!({ "type": "json_object" });
            }
            client
                .post("https://api.groq.com/openai/v1/chat/completions")
                .bearer_auth(api_key)
                .json(&body)
                .send()
                .await
        }
        AiProvider::Openrouter => {
            let messages = if sys_trimmed.is_empty() {
                json!([{ "role": "user", "content": user_prompt }])
            } else {
                json!([
                    { "role": "system", "content": sys_trimmed },
                    { "role": "user", "content": user_prompt }
                ])
            };
            let body = json!({
                "model": model,
                "messages": messages,
                "temperature": 0.2
            });
            client
                .post("https://openrouter.ai/api/v1/chat/completions")
                .bearer_auth(api_key)
                .header("HTTP-Referer", "https://github.com/just-trace")
                .header("X-Title", "Just Trace")
                .json(&body)
                .send()
                .await
        }
    }
    .map_err(|e| format_reqwest_error(ai.provider, e, api_key))?;

    let status = resp.status();
    let body_text = resp
        .text()
        .await
        .map_err(|e| format_reqwest_error(ai.provider, e, api_key))?;

    if !status.is_success() {
        return Err(format_http_error(
            ai.provider,
            &model,
            status,
            &body_text,
            api_key,
        ));
    }

    let data: Value = serde_json::from_str(&body_text).map_err(|e| {
        format!(
            "Failed to parse JSON response from {name} (HTTP {}): {}",
            status.as_u16(),
            redact_and_clean(&e.to_string(), api_key)
        )
    })?;

    if let Some(err_msg) = data
        .pointer("/error/message")
        .and_then(Value::as_str)
        .or_else(|| data.pointer("/error").and_then(Value::as_str))
    {
        let clean = redact_and_clean(err_msg, api_key);
        if !clean.is_empty() {
            return Err(format!("{name} error: {clean}"));
        }
    }

    let text = match ai.provider {
        AiProvider::Gemini => data
            .pointer("/candidates/0/content/parts/0/text")
            .and_then(Value::as_str),
        AiProvider::Groq | AiProvider::Openrouter => data
            .pointer("/choices/0/message/content")
            .and_then(Value::as_str),
    };

    if let Some(reply) = text {
        return Ok(reply.to_string());
    }

    if ai.provider == AiProvider::Gemini {
        if let Some(reason) = data
            .pointer("/promptFeedback/blockReason")
            .and_then(Value::as_str)
            .or_else(|| data.pointer("/candidates/0/finishReason").and_then(Value::as_str))
        {
            return Err(format!("{name} returned no text (reason: {reason})."));
        }
    }

    Err(format!("{name} returned an empty message payload."))
}

pub async fn request_chat_reply(
    ai: &AiConfig,
    language: Option<&str>,
    today_traces: &[TraceEntry],
    history: &[ChatMessage],
    user_message: &str,
) -> Result<String, String> {
    let api_key = ai.api_key.trim();
    if api_key.is_empty() {
        return Err(if is_indonesian(language) {
            "API key belum diatur. Tambahkan di Pengaturan untuk mengobrol dengan AI.".to_string()
        } else {
            "No API key configured. Add one in Settings to chat with AI.".to_string()
        });
    }
    let model = resolved_model(ai);
    let client = build_client()?;
    let name = provider_name(ai.provider);

    let traces_brief: Vec<String> = today_traces
        .iter()
        .take(8)
        .map(|t| format!("- {}", t.content.chars().take(140).collect::<String>()))
        .collect();

    let lang_instruction = if is_indonesian(language) {
        "Respond strictly in natural Indonesian (Bahasa Indonesia) for all summaries, tags/feedback, and chat replies, while keeping JSON keys strictly in English."
    } else {
        "Always respond in the same language the user writes in (defaulting to English if unclear)."
    };

    let mut system_prompt = format!(
        "You are a calm, grounded, concise reflective companion inside Just Trace, a personal daily logbook. Reply in 2 to 4 short sentences max. {lang_instruction} Never use em dashes or flattery."
    );
    if !traces_brief.is_empty() {
        system_prompt.push_str("\n\nBrief context from the user's traces logged today:\n");
        system_prompt.push_str(&traces_brief.join("\n"));
    }

    // Keep sliding window to the last 10 messages so BYOK token usage stays fast and lean.
    let window_start = history.len().saturating_sub(10);
    let recent = &history[window_start..];

    let resp = match ai.provider {
        AiProvider::Gemini => {
            let url = format!(
                "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
            );
            let mut contents = Vec::new();
            for m in recent {
                let role = if m.role == "assistant" { "model" } else { "user" };
                contents.push(json!({
                    "role": role,
                    "parts": [{ "text": m.content }]
                }));
            }
            contents.push(json!({
                "role": "user",
                "parts": [{ "text": user_message }]
            }));
            let body = json!({
                "system_instruction": { "parts": [{ "text": system_prompt }] },
                "contents": contents,
                "generationConfig": { "temperature": 0.55 }
            });
            client
                .post(url)
                .query(&[("key", api_key)])
                .header("x-goog-api-key", api_key)
                .json(&body)
                .send()
                .await
        }
        AiProvider::Groq => {
            let mut messages = vec![json!({ "role": "system", "content": system_prompt })];
            for m in recent {
                let role = if m.role == "assistant" { "assistant" } else { "user" };
                messages.push(json!({ "role": role, "content": m.content }));
            }
            messages.push(json!({ "role": "user", "content": user_message }));
            let body = json!({
                "model": model,
                "messages": messages,
                "temperature": 0.55
            });
            client
                .post("https://api.groq.com/openai/v1/chat/completions")
                .bearer_auth(api_key)
                .json(&body)
                .send()
                .await
        }
        AiProvider::Openrouter => {
            let mut messages = vec![json!({ "role": "system", "content": system_prompt })];
            for m in recent {
                let role = if m.role == "assistant" { "assistant" } else { "user" };
                messages.push(json!({ "role": role, "content": m.content }));
            }
            messages.push(json!({ "role": "user", "content": user_message }));
            let body = json!({
                "model": model,
                "messages": messages,
                "temperature": 0.55
            });
            client
                .post("https://openrouter.ai/api/v1/chat/completions")
                .bearer_auth(api_key)
                .header("HTTP-Referer", "https://github.com/just-trace")
                .header("X-Title", "Just Trace")
                .json(&body)
                .send()
                .await
        }
    }
    .map_err(|e| format_reqwest_error(ai.provider, e, api_key))?;

    let status = resp.status();
    let body_text = resp
        .text()
        .await
        .map_err(|e| format_reqwest_error(ai.provider, e, api_key))?;
    if !status.is_success() {
        return Err(format_http_error(ai.provider, &model, status, &body_text, api_key));
    }

    let data: Value = serde_json::from_str(&body_text).map_err(|e| {
        format!(
            "Failed to parse JSON response from {name} (HTTP {}): {}",
            status.as_u16(),
            redact_and_clean(&e.to_string(), api_key)
        )
    })?;
    if let Some(err_msg) = data
        .pointer("/error/message")
        .and_then(Value::as_str)
        .or_else(|| data.pointer("/error").and_then(Value::as_str))
    {
        let clean = redact_and_clean(err_msg, api_key);
        if !clean.is_empty() {
            return Err(format!("{name} error: {clean}"));
        }
    }

    let text = match ai.provider {
        AiProvider::Gemini => data
            .pointer("/candidates/0/content/parts/0/text")
            .and_then(Value::as_str),
        AiProvider::Groq | AiProvider::Openrouter => data
            .pointer("/choices/0/message/content")
            .and_then(Value::as_str),
    };

    let reply = text
        .map(strip_em_dashes)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("{name} returned an empty chat reply."))?;
    Ok(reply)
}

pub async fn request_daily_audit(
    ai: &AiConfig,
    language: Option<&str>,
    answers: &CheckInAnswers,
    today_traces: &[TraceEntry],
    today_chat: &[ChatMessage],
) -> Result<DailyAudit, String> {
    let lang_instruction = if is_indonesian(language) {
        "Respond strictly in natural Indonesian (Bahasa Indonesia) for all summaries, tags/feedback, and chat replies, while keeping JSON keys strictly in English. Keep enum values (label, mood) strictly in English."
    } else {
        "Write the summary in the same language the user wrote in (defaulting to English if unclear), while keeping all JSON keys and enum values (label, mood) strictly in English."
    };
    let system_prompt = format!(
        "You are a concise, objective daily log auditor. Infer the day's score, mood, tags, and summary from the user's template check-in answers, free-form traces, and/or /chat conversation. Return ONLY valid JSON matching this exact schema: {{\"level\": 1 | 2 | 3, \"label\": \"Low\" | \"Medium\" | \"Optimal\", \"summary\": \"1-2 objective sentences without em dashes.\", \"tags\": [\"#build\"], \"mood\": \"Focused\" | \"Flow\" | \"Chill\" | \"Tired\"}}. Level rubric: 1=Low (minimal output, poor rest or rough day), 2=Medium (solid steady effort), 3=Optimal (clear progress and good recovery/consistency). {lang_instruction} Never use em dashes or flattery."
    );

    let mut template_lines = Vec::new();
    if !answers.responses.is_empty() {
        for pair in &answers.responses {
            let q = pair.question.trim();
            let a = pair.answer.trim();
            if !q.is_empty() && !a.is_empty() {
                template_lines.push(format!("- {q}: {a}"));
            }
        }
    } else {
        if !answers.overall_vibe.trim().is_empty() {
            template_lines.push(format!("- Overall day: {}", answers.overall_vibe.trim()));
        }
        if !answers.sleep.trim().is_empty() {
            template_lines.push(format!("- Sleep: {}", answers.sleep.trim()));
        }
        if !answers.nutrition.trim().is_empty() {
            template_lines.push(format!("- Meals: {}", answers.nutrition.trim()));
        }
        if !answers.accomplished.trim().is_empty() {
            template_lines.push(format!("- Worked on: {}", answers.accomplished.trim()));
        }
        if !answers.highlight_or_blocker.trim().is_empty() {
            template_lines.push(format!(
                "- Highlight or blocker: {}",
                answers.highlight_or_blocker.trim()
            ));
        }
    }

    let traces_context: Vec<String> = today_traces
        .iter()
        .take(15)
        .map(|t| {
            let short: String = t.content.chars().take(200).collect();
            let pin = if t.highlighted { " [pinned]" } else { "" };
            if t.tags.is_empty() {
                format!("- {short}{pin}")
            } else {
                format!("- {short} [{}]{pin}", t.tags.join(" "))
            }
        })
        .collect();

    let chat_context: Vec<String> = today_chat
        .iter()
        .take(20)
        .map(|m| {
            let role = if m.role == "assistant" { "AI" } else { "User" };
            let short: String = m.content.chars().take(200).collect();
            format!("- {role}: {short}")
        })
        .collect();

    let user_prompt = format!(
        "Daily template answers:\n{}\n\nFree-form traces today:\n{}\n\nToday's /chat conversation:\n{}",
        if template_lines.is_empty() {
            "(none provided)".to_string()
        } else {
            template_lines.join("\n")
        },
        if traces_context.is_empty() {
            "(none)".to_string()
        } else {
            traces_context.join("\n")
        },
        if chat_context.is_empty() {
            "(none)".to_string()
        } else {
            chat_context.join("\n")
        }
    );

    let raw = send_prompt(ai, &system_prompt, &user_prompt, true).await?;
    parse_daily_audit_json(&raw, ai.provider, answers.clone())
}

pub async fn request_annual_recap(
    ai: &AiConfig,
    language: Option<&str>,
    cycle: &CycleData,
) -> Result<AnnualRecapCache, String> {
    let mut dates: Vec<&String> = cycle.days.keys().collect();
    dates.sort();

    let mid = dates.len() / 2;
    let summarize_slice = |slice: &[&String]| -> String {
        let mut lines = Vec::new();
        for d in slice.iter().take(18) {
            if let Some(day) = cycle.days.get(*d) {
                let snippet = if let Some(audit) = &day.audit {
                    audit.summary.clone()
                } else if let Some(first) = day.traces.first() {
                    first.content.chars().take(120).collect()
                } else if let Some(chat) = day.chat_messages.iter().find(|m| m.role == "user") {
                    chat.content.chars().take(120).collect()
                } else {
                    continue;
                };
                lines.push(format!("{d}: {snippet}"));
            }
        }
        if lines.is_empty() {
            "(no entries)".to_string()
        } else {
            lines.join("\n")
        }
    };

    let early = summarize_slice(&dates[..mid]);
    let late = summarize_slice(&dates[mid..]);
    let total_traces: usize = cycle.days.values().map(|d| d.traces.len()).sum();

    let cycle_label = format_cycle_label(&cycle.start_date, &cycle.end_date);
    let lang_instruction = if is_indonesian(language) {
        "Respond strictly in natural Indonesian (Bahasa Indonesia) for all summaries, tags/feedback, and chat replies, while keeping JSON keys strictly in English."
    } else {
        "Write the text values in the user's primary language (defaulting to English if unclear) while keeping all JSON keys strictly in English."
    };
    let system_prompt = format!(
        "You are writing an honest, grounded annual reflection for a personal logbook. Return ONLY valid JSON matching: {{\"growthComparison\": \"2-3 sentences comparing early-cycle vs late-cycle patterns.\", \"personaTitle\": \"2-4 word title\", \"closingNote\": \"2 concise grounded sentences.\"}}. {lang_instruction} Never use em dashes, hype, or fabricated facts."
    );
    let user_prompt = format!(
        "Cycle: {} ({} to {}), {} active days, {} traces.\n\nEarly-cycle sample:\n{}\n\nLate-cycle sample:\n{}",
        cycle_label, cycle.start_date, cycle.end_date, dates.len(), total_traces, early, late
    );

    let raw = send_prompt(ai, &system_prompt, &user_prompt, true).await?;
    parse_recap_json(&raw, &cycle.cycle_id)
}

pub async fn test_provider_connection(ai: &AiConfig) -> Result<String, String> {
    let _ = send_prompt(ai, "", "Reply with OK.", false).await?;
    Ok(format!(
        "Connected to {} ({}).",
        provider_name(ai.provider),
        resolved_model(ai)
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_answers() -> CheckInAnswers {
        CheckInAnswers {
            accomplished: "Finished storage layer".to_string(),
            sleep: "7.5 hours, rested".to_string(),
            nutrition: "Regular meals".to_string(),
            highlight_or_blocker: "Rust tests passed".to_string(),
            overall_vibe: "Good".to_string(),
            responses: Vec::new(),
        }
    }

    #[test]
    fn extracts_json_from_fences_and_prose() {
        let fenced = "```json\n{\"level\":2,\"label\":\"Medium\",\"summary\":\"Steady day.\",\"tags\":[\"build\"],\"mood\":\"Focused\"}\n```";
        let extracted = extract_json_object(fenced).unwrap();
        assert!(extracted.starts_with('{') && extracted.ends_with('}'));

        let with_prose = "Here is the audit:\n{\"level\":3,\"summary\":\"Strong day.\"}\nDone.";
        let extracted2 = extract_json_object(with_prose).unwrap();
        assert_eq!(extracted2, "{\"level\":3,\"summary\":\"Strong day.\"}");
    }

    #[test]
    fn parses_daily_audit_strictly_and_strips_em_dash() {
        let raw = "{\"level\":3,\"label\":\"Optimal\",\"summary\":\"Solid progress \u{2014} good sleep.\",\"tags\":[\"Build\",\"#health\",\"Build\"],\"mood\":\"Flow\"}";
        let audit = parse_daily_audit_json(raw, AiProvider::Gemini, sample_answers()).unwrap();
        assert_eq!(audit.level, 3);
        assert_eq!(audit.label, AuditLabel::Optimal);
        assert!(!audit.summary.contains('\u{2014}'));
        assert_eq!(audit.tags, vec!["#build", "#health"]);
        assert_eq!(audit.mood, Mood::Flow);

        let bad_level = "{\"level\":4,\"label\":\"Optimal\",\"summary\":\"Bad\"}";
        assert!(parse_daily_audit_json(bad_level, AiProvider::Groq, sample_answers()).is_err());
    }

    #[test]
    fn builds_offline_audit_preserving_answers() {
        let audit = build_offline_audit(&sample_answers(), &[], &[], Some(3), None, None);
        assert_eq!(audit.source, "offline");
        assert_eq!(audit.level, 3);
        assert_eq!(audit.label, AuditLabel::Optimal);
        assert_eq!(audit.answers.accomplished, "Finished storage layer");
        assert!(audit.provider.is_none());
    }

    #[test]
    fn builds_offline_audit_from_traces_only() {
        let empty = CheckInAnswers {
            accomplished: String::new(),
            sleep: String::new(),
            nutrition: String::new(),
            highlight_or_blocker: String::new(),
            overall_vibe: String::new(),
            responses: Vec::new(),
        };
        let traces = vec![
            TraceEntry {
                id: "1".to_string(),
                content: "Finished slash command bar".to_string(),
                created_at: "2026-12-24T10:00:00Z".to_string(),
                updated_at: "2026-12-24T10:00:00Z".to_string(),
                mood: None,
                tags: vec!["#build".to_string()],
                highlighted: true,
                attachments: vec![],
            },
            TraceEntry {
                id: "2".to_string(),
                content: "Ran 5km in the evening".to_string(),
                created_at: "2026-12-24T18:00:00Z".to_string(),
                updated_at: "2026-12-24T18:00:00Z".to_string(),
                mood: None,
                tags: vec!["#health".to_string()],
                highlighted: false,
                attachments: vec![],
            },
        ];
        let audit = build_offline_audit(&empty, &traces, &[], None, None, None);
        assert_eq!(audit.level, 2);
        assert_eq!(audit.label, AuditLabel::Medium);
        assert!(audit.summary.contains("2 traces"));
        assert!(audit.tags.contains(&"#build".to_string()));
    }

    #[test]
    fn formats_provider_http_errors_and_redacts_api_key() {
        let gemini_err = r#"{"error":{"code":400,"message":"API key secret-key-123 not valid. Please pass a valid API key.","status":"INVALID_ARGUMENT"}}"#;
        let msg = format_http_error(
            AiProvider::Gemini,
            "gemini-2.5-flash",
            reqwest::StatusCode::BAD_REQUEST,
            gemini_err,
            "secret-key-123",
        );
        assert_eq!(
            msg,
            "Gemini HTTP 400: API key [REDACTED] not valid. Please pass a valid API key."
        );

        let groq_err = r#"{"error":{"message":"The model `bad-model` does not exist"}}"#;
        let msg2 = format_http_error(
            AiProvider::Groq,
            "bad-model",
            reqwest::StatusCode::NOT_FOUND,
            groq_err,
            "gsk_test",
        );
        assert_eq!(msg2, "Groq HTTP 404: The model `bad-model` does not exist");
    }

    #[test]
    fn normalizes_gemini_models_prefix() {
        let cfg = AiConfig {
            provider: AiProvider::Gemini,
            api_key: "k".to_string(),
            model: "models/gemini-3.5-flash-lite".to_string(),
        };
        assert_eq!(resolved_model(&cfg), "gemini-3.5-flash-lite");
    }

    #[test]
    fn builds_offline_audit_from_dynamic_responses() {
        use crate::models::TemplateAnswerPair;
        let answers = CheckInAnswers {
            responses: vec![
                TemplateAnswerPair {
                    question: "Deep focus?".to_string(),
                    answer: "A: 3+ hours".to_string(),
                    score: Some(3),
                },
                TemplateAnswerPair {
                    question: "Energy?".to_string(),
                    answer: "A: High".to_string(),
                    score: Some(3),
                },
                TemplateAnswerPair {
                    question: "Main win?".to_string(),
                    answer: "Shipped dynamic template".to_string(),
                    score: None,
                },
            ],
            ..CheckInAnswers::default()
        };
        let audit = build_offline_audit(&answers, &[], &[], None, None, None);
        assert_eq!(audit.level, 3);
        assert_eq!(audit.label, AuditLabel::Optimal);
        assert!(audit.summary.contains("Deep focus?"));
        assert!(audit.summary.contains("Shipped dynamic template"));
    }

    #[test]
    fn builds_offline_audit_from_chat_messages_only() {
        let chat = vec![
            ChatMessage {
                id: "c1".to_string(),
                role: "user".to_string(),
                content: "Hari ini cukup capek tapi selesai refactor.".to_string(),
                timestamp: "2026-12-24T17:00:00Z".to_string(),
            },
            ChatMessage {
                id: "c2".to_string(),
                role: "assistant".to_string(),
                content: "Bagus sudah selesai refactor hari ini.".to_string(),
                timestamp: "2026-12-24T17:00:05Z".to_string(),
            },
        ];
        let audit = build_offline_audit(&CheckInAnswers::default(), &[], &chat, None, None, None);
        assert_eq!(audit.level, 1);
        assert!(audit.summary.contains("selesai refactor"));

        let audit_id =
            build_offline_audit(&CheckInAnswers::default(), &[], &chat, None, None, Some("id"));
        assert!(audit_id.summary.contains("Audit offline dari 1 catatan obrolan"));
    }
}
