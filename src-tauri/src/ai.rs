use crate::models::{
    AiConfig, AiProvider, AnnualRecapCache, AuditLabel, ChatMessage, CheckInAnswers, CycleData,
    DailyAudit, Mood, TraceEntry, UserConfig,
};
use crate::storage::{format_cycle_label, is_id_language, localized_msg};
use chrono::{DateTime, Datelike, Local, Weekday};
use reqwest::Client;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::time::Duration;

const REQUEST_TIMEOUT_SECS: u64 = 25;
const OLLAMA_TIMEOUT_SECS: u64 = 90;
const OLLAMA_CHAT_URL: &str = "http://localhost:11434/api/chat";
const OLLAMA_NUM_CTX: u32 = 4096;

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
        AiProvider::Ollama => "Ollama",
    }
}

fn default_model(provider: AiProvider) -> &'static str {
    match provider {
        AiProvider::Gemini => "gemini-3.5-flash-lite",
        AiProvider::Groq => "llama-3.3-70b-versatile",
        AiProvider::Openrouter => "meta-llama/llama-3.3-70b-instruct:free",
        AiProvider::Ollama => "qwen3.5:4b",
    }
}

pub fn is_provider_configured(ai: &AiConfig) -> bool {
    matches!(ai.provider, AiProvider::Ollama) || !ai.api_key.trim().is_empty()
}

fn client_timeout_secs(provider: AiProvider) -> u64 {
    if provider == AiProvider::Ollama {
        OLLAMA_TIMEOUT_SECS
    } else {
        REQUEST_TIMEOUT_SECS
    }
}

fn resolved_model(ai: &AiConfig) -> String {
    let trimmed = ai.model.trim();
    let normalized = match ai.provider {
        AiProvider::Gemini => trimmed.strip_prefix("models/").unwrap_or(trimmed).trim(),
        AiProvider::Groq | AiProvider::Openrouter | AiProvider::Ollama => trimmed,
    };
    if normalized.is_empty() {
        default_model(ai.provider).to_string()
    } else {
        normalized.to_string()
    }
}

fn daily_audit_json_schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "level": { "type": "integer", "enum": [1, 2, 3] },
            "label": { "type": "string", "enum": ["Low", "Medium", "Optimal"] },
            "summary": { "type": "string" },
            "tags": {
                "type": "array",
                "items": { "type": "string" }
            },
            "mood": { "type": "string", "enum": ["Focused", "Flow", "Chill", "Tired"] }
        },
        "required": ["level", "label", "summary", "tags", "mood"]
    })
}

fn annual_recap_json_schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "growthComparison": { "type": "string" },
            "personaTitle": { "type": "string" },
            "closingNote": { "type": "string" }
        },
        "required": ["growthComparison", "personaTitle", "closingNote"]
    })
}

fn build_ollama_chat_body(
    model: &str,
    messages: Value,
    format_schema: Option<Value>,
    temperature: Option<f32>,
) -> Value {
    let mut options = json!({
        "num_ctx": OLLAMA_NUM_CTX
    });
    if let Some(temp) = temperature {
        options["temperature"] = if temp == 0.0 { json!(0) } else { json!(temp) };
    }
    let mut body = json!({
        "model": model,
        "messages": messages,
        "stream": false,
        "think": false,
        "options": options
    });
    if let Some(schema) = format_schema {
        body["format"] = schema;
    }
    body
}

fn format_local_datetime(dt: DateTime<Local>, language: Option<&str>) -> String {
    let weekday = match (is_id_language(language), dt.weekday()) {
        (true, Weekday::Mon) => "Senin",
        (true, Weekday::Tue) => "Selasa",
        (true, Weekday::Wed) => "Rabu",
        (true, Weekday::Thu) => "Kamis",
        (true, Weekday::Fri) => "Jumat",
        (true, Weekday::Sat) => "Sabtu",
        (true, Weekday::Sun) => "Minggu",
        (false, Weekday::Mon) => "Monday",
        (false, Weekday::Tue) => "Tuesday",
        (false, Weekday::Wed) => "Wednesday",
        (false, Weekday::Thu) => "Thursday",
        (false, Weekday::Fri) => "Friday",
        (false, Weekday::Sat) => "Saturday",
        (false, Weekday::Sun) => "Sunday",
    };
    format!("{weekday}, {}", dt.format("%Y-%m-%d %H:%M"))
}

fn current_local_datetime_context(language: Option<&str>) -> String {
    format_local_datetime(Local::now(), language)
}

fn format_entry_time(timestamp: &str) -> String {
    DateTime::parse_from_rfc3339(timestamp.trim())
        .map(|dt| dt.with_timezone(&Local).format("%H:%M").to_string())
        .unwrap_or_default()
}

fn format_chat_with_time(timestamp: &str, content: &str) -> String {
    let time = format_entry_time(timestamp);
    if time.is_empty() {
        content.to_string()
    } else {
        format!("[{time}] {content}")
    }
}

#[derive(Debug, Clone, Default)]
pub struct GoalProfile {
    pub goals: Vec<String>,
    pub recovery: Option<String>,
    pub distraction: Option<String>,
}

impl GoalProfile {
    pub fn from_config(config: &UserConfig) -> Self {
        let goals = config
            .goals
            .iter()
            .map(|g| g.trim().to_string())
            .filter(|g| !g.is_empty())
            .take(3)
            .collect();
        let recovery = config
            .recovery
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);
        let distraction = config
            .distraction
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);
        Self {
            goals,
            recovery,
            distraction,
        }
    }

    pub fn is_empty(&self) -> bool {
        self.goals.is_empty() && self.recovery.is_none() && self.distraction.is_none()
    }

    pub fn format_for_prompt(&self) -> Option<String> {
        if self.is_empty() {
            return None;
        }
        let mut lines = Vec::new();
        if !self.goals.is_empty() {
            let numbered: Vec<String> = self
                .goals
                .iter()
                .enumerate()
                .map(|(idx, g)| format!("{}. {g}", idx + 1))
                .collect();
            lines.push(format!("- Goals: {}", numbered.join(" | ")));
        }
        if let Some(rec) = &self.recovery {
            lines.push(format!("- Intentional recovery / rest: {rec}"));
        }
        if let Some(dist) = &self.distraction {
            lines.push(format!("- Main distractions: {dist}"));
        }
        Some(format!("User goal profile:\n{}", lines.join("\n")))
    }
}

fn build_chat_system_prompt(
    ai: &AiConfig,
    language: Option<&str>,
    goal_profile: &GoalProfile,
    today_traces: &[TraceEntry],
    now_context: &str,
) -> String {
    let name = provider_name(ai.provider);
    let model = resolved_model(ai);
    let lang_instruction = if is_indonesian(language) {
        "Respond strictly in natural Indonesian (Bahasa Indonesia) for all summaries, tags/feedback, and chat replies, while keeping JSON keys strictly in English."
    } else {
        "Always respond in the same language the user writes in (defaulting to English if unclear)."
    };

    let traces_brief: Vec<String> = today_traces
        .iter()
        .take(8)
        .map(|t| {
            let short: String = t.content.chars().take(140).collect();
            let time = format_entry_time(&t.created_at);
            if time.is_empty() {
                format!("- {short}")
            } else {
                format!("- [{time}] {short}")
            }
        })
        .collect();

    let mut system_prompt = format!(
        "You are a calm, grounded, concise reflective companion inside Just Trace, a personal daily logbook. \
Current local date and time: {now_context}. \
Active AI configuration: {name} ({model}). \
Reply in 2 to 4 short sentences max. {lang_instruction} \
Never fabricate facts, events, durations, or details that are not in today's logs or this conversation. \
If the user asks what model you are, answer accurately with \"{name} ({model})\". \
If the information provided is missing or unclear, ask exactly one concise clarifying question. \
Never use em dashes or flattery."
    );
    if let Some(profile_block) = goal_profile.format_for_prompt() {
        system_prompt.push_str("\n\n");
        system_prompt.push_str(&profile_block);
    }
    if !traces_brief.is_empty() {
        system_prompt.push_str("\n\nBrief context from the user's traces logged today:\n");
        system_prompt.push_str(&traces_brief.join("\n"));
    }
    system_prompt
}

fn build_daily_audit_prompts(
    language: Option<&str>,
    goal_profile: &GoalProfile,
    answers: &CheckInAnswers,
    today_traces: &[TraceEntry],
    today_chat: &[ChatMessage],
    now_context: &str,
) -> (String, String) {
    let lang_instruction = if is_indonesian(language) {
        "Respond strictly in natural Indonesian (Bahasa Indonesia) for all summaries, tags/feedback, and chat replies, while keeping JSON keys strictly in English. Keep enum values (label, mood) strictly in English."
    } else {
        "Write the summary in the same language the user wrote in (defaulting to English if unclear), while keeping all JSON keys and enum values (label, mood) strictly in English."
    };
    let rubric = if goal_profile.is_empty() {
        "Level rubric: 1=Low (minimal output, poor rest or rough day), 2=Medium (solid steady effort), 3=Optimal (clear progress and good recovery/consistency). Do not fabricate facts or durations that were not recorded."
    } else {
        "Level rubric based on the user's goal profile: \
Determine the level strictly from ACTIVITIES that support the stated goals, NOT from outcomes, mood, or fatigue. \
If there is real work on any stated goal, the level MUST be at least 2, even without a finished result. \
1=Low (almost no work/progress on stated goals, or day dominated by distractions), \
2=Medium (real work or small progress on a goal even without a finished result, or an intentional recovery/rest day), \
3=Optimal (clear progress on at least one stated goal). \
Examples: \
1) Target: membuat game. \"Debugging 5 jam, belum ketemu, capek.\" -> level 2, mood Tired. \
2) Target: membuat game. \"Fitur inventory selesai.\" -> level 3. \
3) Target: membuat game. \"Seharian scroll video, tidak ngoding.\" -> level 1. \
Never fabricate facts or durations that were not recorded."
    };
    let system_prompt = format!(
        "You are a concise, objective daily log auditor. Current local date and time: {now_context}. \
Infer the day's score, mood, tags, and summary from the user's template check-in answers, free-form traces, and/or /chat conversation. \
Return ONLY valid JSON matching this exact schema: {{\"level\": 1 | 2 | 3, \"label\": \"Low\" | \"Medium\" | \"Optimal\", \"summary\": \"1-2 objective sentences without em dashes.\", \"tags\": [\"#build\"], \"mood\": \"Focused\" | \"Flow\" | \"Chill\" | \"Tired\"}}. \
{rubric} \
If the available information is limited or brief, state plainly in the summary that the information is limited. \
{lang_instruction} Never use em dashes or flattery."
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
            let time = format_entry_time(&t.created_at);
            let time_prefix = if time.is_empty() {
                String::new()
            } else {
                format!("[{time}] ")
            };
            if t.tags.is_empty() {
                format!("- {time_prefix}{short}{pin}")
            } else {
                format!("- {time_prefix}{short} [{}]{pin}", t.tags.join(" "))
            }
        })
        .collect();

    let chat_context: Vec<String> = today_chat
        .iter()
        .take(20)
        .map(|m| {
            let role = if m.role == "assistant" { "AI" } else { "User" };
            let short: String = m.content.chars().take(200).collect();
            let time = format_entry_time(&m.timestamp);
            if time.is_empty() {
                format!("- {role}: {short}")
            } else {
                format!("- [{time}] {role}: {short}")
            }
        })
        .collect();

    let profile_section = goal_profile
        .format_for_prompt()
        .map(|block| format!("\n\n{block}"))
        .unwrap_or_default();

    let user_prompt = format!(
        "Current local date and time: {now_context}{profile_section}\n\nDaily template answers:\n{}\n\nFree-form traces today:\n{}\n\nToday's /chat conversation:\n{}",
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

    (system_prompt, user_prompt)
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
    parse_daily_audit_json_localized(raw, provider, answers, None)
}

fn parse_daily_audit_json_localized(
    raw: &str,
    provider: AiProvider,
    answers: CheckInAnswers,
    language: Option<&str>,
) -> Result<DailyAudit, String> {
    let json_slice = extract_json_object(raw).map_err(|_| {
        localized_msg(
            language,
            "AI returned an unreadable response format.",
            "AI mengembalikan format respons yang tidak dapat dibaca.",
        )
        .to_string()
    })?;
    let parsed: RawDailyAudit = serde_json::from_str(json_slice).map_err(|_| {
        localized_msg(
            language,
            "AI returned an unreadable response format.",
            "AI mengembalikan format respons yang tidak dapat dibaca.",
        )
        .to_string()
    })?;

    if !(1..=3).contains(&parsed.level) {
        return Err(localized_msg(
            language,
            "AI returned an out-of-range level (expected 1, 2, or 3).",
            "AI mengembalikan level di luar rentang (harus 1, 2, atau 3).",
        )
        .to_string());
    }

    let summary = strip_em_dashes(&parsed.summary);
    if summary.is_empty() {
        return Err(localized_msg(
            language,
            "AI returned an empty summary.",
            "AI mengembalikan ringkasan kosong.",
        )
        .to_string());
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
    parse_recap_json_localized(raw, cycle_id, None)
}

fn parse_recap_json_localized(
    raw: &str,
    cycle_id: &str,
    language: Option<&str>,
) -> Result<AnnualRecapCache, String> {
    let json_slice = extract_json_object(raw).map_err(|_| {
        localized_msg(
            language,
            "AI returned an unreadable recap format.",
            "AI mengembalikan format rekap yang tidak dapat dibaca.",
        )
        .to_string()
    })?;
    let parsed: RawRecap = serde_json::from_str(json_slice).map_err(|_| {
        localized_msg(
            language,
            "AI returned an unreadable recap format.",
            "AI mengembalikan format rekap yang tidak dapat dibaca.",
        )
        .to_string()
    })?;

    let growth = strip_em_dashes(&parsed.growth_comparison);
    let title = strip_em_dashes(&parsed.persona_title);
    let closing = strip_em_dashes(&parsed.closing_note);
    if growth.is_empty() || title.is_empty() || closing.is_empty() {
        return Err(localized_msg(
            language,
            "AI returned incomplete recap fields.",
            "AI mengembalikan bagian rekap yang tidak lengkap.",
        )
        .to_string());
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
    is_id_language(language)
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

fn build_client(provider: AiProvider) -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(client_timeout_secs(provider)))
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

#[cfg(test)]
fn format_http_error(
    provider: AiProvider,
    model: &str,
    status: reqwest::StatusCode,
    body: &str,
    api_key: &str,
) -> String {
    format_http_error_localized(provider, model, status, body, api_key, None)
}

fn format_http_error_localized(
    provider: AiProvider,
    model: &str,
    status: reqwest::StatusCode,
    body: &str,
    api_key: &str,
    language: Option<&str>,
) -> String {
    let name = provider_name(provider);
    let code = status.as_u16();
    let detail = extract_provider_error_detail(body);
    if provider == AiProvider::Ollama {
        let lower_detail = detail.as_deref().unwrap_or("").to_lowercase();
        if code == 404 || lower_detail.contains("not found") || lower_detail.contains("try pulling") {
            return if is_indonesian(language) {
                format!("Model Ollama '{model}' belum tersedia. Unduh dulu dengan: ollama pull {model}")
            } else {
                format!("Ollama model '{model}' was not found. Pull it first with: ollama pull {model}")
            };
        }
    }
    if let Some(detail) = detail {
        let clean = redact_and_clean(&detail, api_key);
        if !clean.is_empty() {
            return format!("{name} HTTP {code}: {clean}");
        }
    }
    match code {
        401 | 403 => {
            if is_indonesian(language) {
                format!("{name} HTTP {code}: API key tidak valid atau tidak memiliki izin.")
            } else {
                format!("{name} HTTP {code}: Invalid API key or unauthorized.")
            }
        }
        404 => {
            if is_indonesian(language) {
                format!("{name} HTTP {code}: Model '{model}' tidak ditemukan.")
            } else {
                format!("{name} HTTP {code}: Model '{model}' was not found.")
            }
        }
        429 => {
            if is_indonesian(language) {
                format!("{name} HTTP {code}: Batas permintaan atau kuota terlampaui.")
            } else {
                format!("{name} HTTP {code}: Rate limit or quota exceeded.")
            }
        }
        _ => {
            let reason = status.canonical_reason().unwrap_or("Request failed");
            format!("{name} HTTP {code} ({reason}).")
        }
    }
}

fn format_reqwest_error(
    provider: AiProvider,
    err: reqwest::Error,
    api_key: &str,
    language: Option<&str>,
) -> String {
    if provider == AiProvider::Ollama {
        if err.is_connect() {
            return if is_indonesian(language) {
                "Ollama tidak aktif di http://localhost:11434. Jalankan Ollama (ollama serve) lalu coba lagi."
                    .to_string()
            } else {
                "Ollama is not running at http://localhost:11434. Start Ollama (ollama serve) and try again."
                    .to_string()
            };
        }
        if err.is_timeout() {
            return if is_indonesian(language) {
                "Permintaan Ollama melewati batas waktu 90 detik. Model mungkin masih dimuat atau terlalu lambat di perangkat ini."
                    .to_string()
            } else {
                "Ollama request timed out after 90s. The model may still be loading or too slow for this device."
                    .to_string()
            };
        }
    }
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
    language: Option<&str>,
    system_prompt: &str,
    user_prompt: &str,
    json_schema: Option<Value>,
    ollama_temperature: Option<f32>,
) -> Result<String, String> {
    let api_key = ai.api_key.trim();
    if ai.provider != AiProvider::Ollama && api_key.is_empty() {
        return Err(localized_msg(
            language,
            "No API key provided. Paste your API key before testing.",
            "API key belum diisi. Tempel API key kamu terlebih dahulu.",
        )
        .to_string());
    }
    let model = resolved_model(ai);
    let client = build_client(ai.provider)?;
    let name = provider_name(ai.provider);
    let sys_trimmed = system_prompt.trim();
    let force_json = json_schema.is_some();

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
        AiProvider::Ollama => {
            let messages = if sys_trimmed.is_empty() {
                json!([{ "role": "user", "content": user_prompt }])
            } else {
                json!([
                    { "role": "system", "content": sys_trimmed },
                    { "role": "user", "content": user_prompt }
                ])
            };
            let body = build_ollama_chat_body(&model, messages, json_schema, ollama_temperature);
            client.post(OLLAMA_CHAT_URL).json(&body).send().await
        }
    }
    .map_err(|e| format_reqwest_error(ai.provider, e, api_key, language))?;

    let status = resp.status();
    let body_text = resp
        .text()
        .await
        .map_err(|e| format_reqwest_error(ai.provider, e, api_key, language))?;

    if !status.is_success() {
        return Err(format_http_error_localized(
            ai.provider,
            &model,
            status,
            &body_text,
            api_key,
            language,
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
        if ai.provider == AiProvider::Ollama && err_msg.to_lowercase().contains("not found") {
            return Err(if is_indonesian(language) {
                format!("Model Ollama '{model}' belum tersedia. Unduh dulu dengan: ollama pull {model}")
            } else {
                format!("Ollama model '{model}' was not found. Pull it first with: ollama pull {model}")
            });
        }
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
        AiProvider::Ollama => data.pointer("/message/content").and_then(Value::as_str),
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

    Err(if is_indonesian(language) {
        format!("{name} mengembalikan pesan kosong.")
    } else {
        format!("{name} returned an empty message payload.")
    })
}

pub async fn request_chat_reply(
    ai: &AiConfig,
    language: Option<&str>,
    goal_profile: &GoalProfile,
    today_traces: &[TraceEntry],
    history: &[ChatMessage],
    user_message: &str,
) -> Result<String, String> {
    let api_key = ai.api_key.trim();
    if ai.provider != AiProvider::Ollama && api_key.is_empty() {
        return Err(if is_indonesian(language) {
            "API key belum diatur. Tambahkan di Pengaturan untuk mengobrol dengan AI.".to_string()
        } else {
            "No API key configured. Add one in Settings to chat with AI.".to_string()
        });
    }
    let model = resolved_model(ai);
    let client = build_client(ai.provider)?;
    let name = provider_name(ai.provider);
    let now = Local::now();
    let now_context = format_local_datetime(now, language);
    let now_time = now.format("%H:%M").to_string();
    #[cfg(debug_assertions)]
    eprintln!(
        "[Just Trace] chat: Profil Tujuan terpakai: {}",
        if goal_profile.is_empty() { "tidak" } else { "ya" }
    );
    let system_prompt =
        build_chat_system_prompt(ai, language, goal_profile, today_traces, &now_context);
    let timed_user_message = format!("[{now_time}] {user_message}");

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
                    "parts": [{ "text": format_chat_with_time(&m.timestamp, &m.content) }]
                }));
            }
            contents.push(json!({
                "role": "user",
                "parts": [{ "text": timed_user_message }]
            }));
            let body = json!({
                "system_instruction": { "parts": [{ "text": system_prompt }] },
                "contents": contents,
                "generationConfig": { "temperature": 0.55 }
            });
            client
                .post(url)
                .header("x-goog-api-key", api_key)
                .json(&body)
                .send()
                .await
        }
        AiProvider::Groq => {
            let mut messages = vec![json!({ "role": "system", "content": system_prompt })];
            for m in recent {
                let role = if m.role == "assistant" { "assistant" } else { "user" };
                messages.push(json!({
                    "role": role,
                    "content": format_chat_with_time(&m.timestamp, &m.content)
                }));
            }
            messages.push(json!({ "role": "user", "content": timed_user_message }));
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
                messages.push(json!({
                    "role": role,
                    "content": format_chat_with_time(&m.timestamp, &m.content)
                }));
            }
            messages.push(json!({ "role": "user", "content": timed_user_message }));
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
        AiProvider::Ollama => {
            let mut messages = vec![json!({ "role": "system", "content": system_prompt })];
            for m in recent {
                let role = if m.role == "assistant" { "assistant" } else { "user" };
                messages.push(json!({
                    "role": role,
                    "content": format_chat_with_time(&m.timestamp, &m.content)
                }));
            }
            messages.push(json!({ "role": "user", "content": timed_user_message }));
            let body = build_ollama_chat_body(&model, json!(messages), None, None);
            client.post(OLLAMA_CHAT_URL).json(&body).send().await
        }
    }
    .map_err(|e| format_reqwest_error(ai.provider, e, api_key, language))?;

    let status = resp.status();
    let body_text = resp
        .text()
        .await
        .map_err(|e| format_reqwest_error(ai.provider, e, api_key, language))?;
    if !status.is_success() {
        return Err(format_http_error_localized(
            ai.provider,
            &model,
            status,
            &body_text,
            api_key,
            language,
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
        if ai.provider == AiProvider::Ollama && err_msg.to_lowercase().contains("not found") {
            return Err(if is_indonesian(language) {
                format!("Model Ollama '{model}' belum tersedia. Unduh dulu dengan: ollama pull {model}")
            } else {
                format!("Ollama model '{model}' was not found. Pull it first with: ollama pull {model}")
            });
        }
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
        AiProvider::Ollama => data.pointer("/message/content").and_then(Value::as_str),
    };

    let reply = text
        .map(strip_em_dashes)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            if is_indonesian(language) {
                format!("{name} mengembalikan balasan obrolan kosong.")
            } else {
                format!("{name} returned an empty chat reply.")
            }
        })?;
    Ok(reply)
}

pub async fn request_daily_audit(
    ai: &AiConfig,
    language: Option<&str>,
    goal_profile: &GoalProfile,
    answers: &CheckInAnswers,
    today_traces: &[TraceEntry],
    today_chat: &[ChatMessage],
) -> Result<DailyAudit, String> {
    let now_context = current_local_datetime_context(language);
    #[cfg(debug_assertions)]
    eprintln!(
        "[Just Trace] audit: Profil Tujuan terpakai: {}",
        if goal_profile.is_empty() { "tidak" } else { "ya" }
    );
    let (system_prompt, user_prompt) = build_daily_audit_prompts(
        language,
        goal_profile,
        answers,
        today_traces,
        today_chat,
        &now_context,
    );

    let raw = send_prompt(
        ai,
        language,
        &system_prompt,
        &user_prompt,
        Some(daily_audit_json_schema()),
        Some(0.0),
    )
    .await?;
    parse_daily_audit_json_localized(&raw, ai.provider, answers.clone(), language)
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

    let raw = send_prompt(
        ai,
        language,
        &system_prompt,
        &user_prompt,
        Some(annual_recap_json_schema()),
        None,
    )
    .await?;
    parse_recap_json_localized(&raw, &cycle.cycle_id, language)
}

pub async fn test_provider_connection(ai: &AiConfig) -> Result<String, String> {
    let _ = send_prompt(ai, None, "", "Reply with OK.", None, None).await?;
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

    #[test]
    fn ollama_provider_config_payload_and_errors() {
        let cfg = AiConfig {
            provider: AiProvider::Ollama,
            api_key: String::new(),
            model: String::new(),
        };
        assert_eq!(serde_json::to_string(&cfg.provider).unwrap(), "\"ollama\"");
        assert_eq!(resolved_model(&cfg), "qwen3.5:4b");
        assert!(is_provider_configured(&cfg));
        assert_eq!(client_timeout_secs(AiProvider::Ollama), 90);
        assert_eq!(client_timeout_secs(AiProvider::Gemini), 25);

        let body = build_ollama_chat_body(
            "qwen3.5:4b",
            json!([{ "role": "user", "content": "hi" }]),
            Some(daily_audit_json_schema()),
            None,
        );
        assert_eq!(body["stream"], false);
        assert_eq!(body["think"], false);
        assert_eq!(body["options"]["num_ctx"], 4096);
        assert_eq!(
            body["format"]["required"],
            json!(["level", "label", "summary", "tags", "mood"])
        );

        let recap_body = build_ollama_chat_body(
            "qwen3.5:4b",
            json!([{ "role": "user", "content": "recap" }]),
            Some(annual_recap_json_schema()),
            None,
        );
        assert_eq!(
            recap_body["format"]["required"],
            json!(["growthComparison", "personaTitle", "closingNote"])
        );

        let not_found_body = r#"{"error":"model 'qwen3.5:4b' not found, try pulling it first"}"#;
        let err_en = format_http_error_localized(
            AiProvider::Ollama,
            "qwen3.5:4b",
            reqwest::StatusCode::NOT_FOUND,
            not_found_body,
            "",
            Some("en"),
        );
        assert!(err_en.contains("ollama pull qwen3.5:4b"));
        let err_id = format_http_error_localized(
            AiProvider::Ollama,
            "qwen3.5:4b",
            reqwest::StatusCode::NOT_FOUND,
            not_found_body,
            "",
            Some("id"),
        );
        assert!(err_id.contains("belum tersedia"));
        assert!(err_id.contains("ollama pull qwen3.5:4b"));
    }

    #[test]
    fn prompts_include_datetime_entry_times_grounding_and_audit_temp_zero() {
        let cfg = AiConfig {
            provider: AiProvider::Ollama,
            api_key: String::new(),
            model: "qwen3.5:4b".to_string(),
        };
        let trace_time = "2026-12-27T09:15:00+07:00";
        let chat_time = "2026-12-27T17:40:00+07:00";
        let expected_trace_hhmm = format_entry_time(trace_time);
        let expected_chat_hhmm = format_entry_time(chat_time);
        assert!(!expected_trace_hhmm.is_empty());
        assert!(!expected_chat_hhmm.is_empty());

        let traces = vec![TraceEntry {
            id: "t1".to_string(),
            content: "Review modul storage".to_string(),
            created_at: trace_time.to_string(),
            updated_at: trace_time.to_string(),
            mood: None,
            tags: vec!["#build".to_string()],
            highlighted: false,
            attachments: vec![],
        }];
        let chats = vec![ChatMessage {
            id: "c1".to_string(),
            role: "user".to_string(),
            content: "Halo, model apa ini?".to_string(),
            timestamp: chat_time.to_string(),
        }];

        let empty_profile = GoalProfile::default();
        let chat_sys = build_chat_system_prompt(
            &cfg,
            Some("id"),
            &empty_profile,
            &traces,
            "Minggu, 2026-12-27 17:52",
        );
        assert!(chat_sys.contains("Minggu, 2026-12-27 17:52"));
        assert!(chat_sys.contains("Ollama (qwen3.5:4b)"));
        assert!(chat_sys.contains(&format!("[{expected_trace_hhmm}] Review modul storage")));
        assert!(chat_sys.contains("one concise clarifying question"));
        assert!(chat_sys.contains("Never fabricate facts"));
        assert!(format_chat_with_time(chat_time, "Halo")
            .starts_with(&format!("[{expected_chat_hhmm}] ")));

        let (audit_sys, audit_user) = build_daily_audit_prompts(
            Some("id"),
            &empty_profile,
            &CheckInAnswers::default(),
            &traces,
            &chats,
            "Minggu, 2026-12-27 17:52",
        );
        assert!(audit_sys.contains("Minggu, 2026-12-27 17:52"));
        assert!(audit_sys.contains("information is limited"));
        assert!(audit_sys.contains("minimal output, poor rest or rough day"));
        assert!(!audit_sys.contains("based on the user's goal profile"));
        assert!(audit_user.contains("Minggu, 2026-12-27 17:52"));
        assert!(audit_user.contains(&format!("[{expected_trace_hhmm}] Review modul storage")));
        assert!(audit_user.contains(&format!("[{expected_chat_hhmm}] User: Halo, model apa ini?")));

        let goal_profile = GoalProfile {
            goals: vec![
                "Ship Just Trace v1.1".to_string(),
                "Study Rust async".to_string(),
            ],
            recovery: Some("Sleep 8h and light walk".to_string()),
            distraction: Some("Doomscrolling short videos".to_string()),
        };
        let chat_with_profile = build_chat_system_prompt(
            &cfg,
            Some("id"),
            &goal_profile,
            &traces,
            "Minggu, 2026-12-27 17:52",
        );
        assert!(chat_with_profile.contains("Ship Just Trace v1.1"));
        assert!(chat_with_profile.contains("Sleep 8h and light walk"));
        assert!(chat_with_profile.contains("Doomscrolling short videos"));

        let (audit_sys_profile, audit_user_profile) = build_daily_audit_prompts(
            Some("id"),
            &goal_profile,
            &CheckInAnswers::default(),
            &traces,
            &chats,
            "Minggu, 2026-12-27 17:52",
        );
        assert!(audit_sys_profile.contains("based on the user's goal profile"));
        assert!(audit_sys_profile.contains("ACTIVITIES that support the stated goals"));
        assert!(audit_sys_profile.contains("level MUST be at least 2"));
        assert!(audit_sys_profile.contains("Debugging 5 jam, belum ketemu, capek."));
        assert!(audit_sys_profile.contains("Fitur inventory selesai."));
        assert!(audit_sys_profile.contains("Seharian scroll video, tidak ngoding."));
        assert!(audit_sys_profile.contains("durations that were not recorded"));
        assert!(audit_user_profile.contains("Ship Just Trace v1.1"));
        assert!(audit_user_profile.contains("Sleep 8h and light walk"));
        assert!(audit_user_profile.contains("Doomscrolling short videos"));

        let legacy_json = r#"{"schemaVersion":1,"onboarded":true,"handle":"efter"}"#;
        let legacy_cfg: UserConfig = serde_json::from_str(legacy_json).unwrap();
        assert!(legacy_cfg.goals.is_empty());
        assert!(legacy_cfg.recovery.is_none());
        assert!(legacy_cfg.distraction.is_none());

        let audit_body = build_ollama_chat_body(
            "qwen3.5:4b",
            json!([{ "role": "user", "content": "audit" }]),
            Some(daily_audit_json_schema()),
            Some(0.0),
        );
        assert_eq!(audit_body["options"]["num_ctx"], 4096);
        assert_eq!(audit_body["options"]["temperature"], 0);

        let err_id = parse_daily_audit_json_localized("not json", AiProvider::Ollama, CheckInAnswers::default(), Some("id"))
            .unwrap_err();
        assert!(err_id.contains("tidak dapat dibaca"));
    }
}
