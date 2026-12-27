use crate::ai::{
    build_offline_audit, build_offline_recap, request_annual_recap, request_chat_reply,
    request_daily_audit, test_provider_connection,
};
use crate::models::{
    AddTraceInput, AiConfig, AttachmentRef, BootstrapPayload, ChatMessage, DailyAuditOutcome,
    DayRecord, RecapOutcome, RunDailyAuditInput, SaveImageInput, SavePngOutcome,
    SendChatMessageInput, SendChatOutcome, TraceEntry, UpdateTraceInput, UserConfig,
    SCHEMA_VERSION,
};
use crate::storage::{
    ensure_dirs, ensure_launch_unlocked, ensure_today, is_valid_month_day, load_config,
    load_or_init_cycle, load_year_days, local_today_naive, local_today_str,
    read_image_as_data_url, remove_attachment_if_exists, save_config_file, save_cycle_file,
    save_image_bytes, validate_relative_attachment_path, StorageLock,
};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use chrono::{Local, NaiveDate};
use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

const MAX_TRACE_CHARS: usize = 10_000;
const MAX_TAGS: usize = 8;
const MAX_PNG_BYTES: usize = 15 * 1024 * 1024;

fn app_data_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
    ensure_dirs(&dir)?;
    Ok(dir)
}

fn normalize_tags(raw: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in raw {
        let trimmed = item.trim().trim_start_matches('#').to_lowercase();
        let cleaned: String = trimmed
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
            if out.len() >= MAX_TAGS {
                break;
            }
        }
    }
    out
}

fn validate_cycle_id(cycle_id: &str) -> Result<(), String> {
    let Some((start, end)) = cycle_id.split_once('_') else {
        return Err("Invalid cycle identifier.".to_string());
    };
    if start.len() != 10
        || end.len() != 10
        || NaiveDate::parse_from_str(start, "%Y-%m-%d").is_err()
        || NaiveDate::parse_from_str(end, "%Y-%m-%d").is_err()
    {
        return Err("Invalid cycle identifier.".to_string());
    }
    Ok(())
}

fn validate_png_filename(name: &str) -> Result<(), String> {
    if name.contains('/') || name.contains('\\') || name.contains("..") {
        return Err("Invalid export filename.".to_string());
    }
    if !name.ends_with(".png") || name.len() < 5 || name.len() > 80 {
        return Err("Export filename must end with .png.".to_string());
    }
    let stem = &name[..name.len() - 4];
    if !stem
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
    {
        return Err("Export filename contains unsupported characters.".to_string());
    }
    Ok(())
}

fn empty_day(date: &str) -> DayRecord {
    DayRecord {
        date: date.to_string(),
        traces: Vec::new(),
        manual_level: None,
        audit: None,
        chat_messages: Vec::new(),
    }
}

#[tauri::command]
pub fn get_local_today() -> String {
    local_today_str()
}

#[tauri::command]
pub fn bootstrap(
    app: AppHandle,
    lock: State<'_, StorageLock>,
) -> Result<BootstrapPayload, String> {
    let _guard = lock.0.lock().map_err(|_| "Storage lock poisoned.")?;
    let base = app_data_path(&app)?;
    let today_naive = local_today_naive();
    let config = load_config(&base)?;
    let cycle = load_or_init_cycle(&base, &config, today_naive)?;
    Ok(BootstrapPayload {
        today: today_naive.format("%Y-%m-%d").to_string(),
        config,
        cycle,
        data_dir: base.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub fn save_config(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    mut config: UserConfig,
) -> Result<BootstrapPayload, String> {
    let _guard = lock.0.lock().map_err(|_| "Storage lock poisoned.")?;
    let handle = config.handle.trim().to_string();
    if handle.is_empty() || handle.chars().count() > 40 {
        return Err("Handle must be between 1 and 40 characters.".to_string());
    }
    if !is_valid_month_day(config.cycle_start_month, config.cycle_start_day) {
        return Err("Choose a valid cycle start month and day.".to_string());
    }

    config.schema_version = SCHEMA_VERSION;
    config.handle = handle;
    config.ai.api_key = config.ai.api_key.trim().to_string();
    config.ai.model = config.ai.model.trim().to_string();

    if config.template_questions.len() > 20 {
        return Err("Template can have at most 20 questions.".to_string());
    }
    for q in &mut config.template_questions {
        q.id = q.id.trim().to_string();
        if q.id.is_empty() {
            q.id = Uuid::new_v4().to_string();
        }
        q.prompt = q.prompt.trim().to_string();
        if q.prompt.is_empty() {
            return Err("Each template question must have a non-empty prompt.".to_string());
        }
        if q.kind != "choice" && q.kind != "text" {
            return Err("Template question type must be 'choice' or 'text'.".to_string());
        }
        if q.kind == "choice" {
            let opts = q
                .options
                .as_mut()
                .ok_or_else(|| "Choice questions require options.".to_string())?;
            if opts.is_empty() || opts.len() > 3 {
                return Err("Choice questions must have between 1 and 3 options.".to_string());
            }
            for opt in opts.iter_mut() {
                opt.key = opt.key.trim().to_uppercase();
                opt.label = opt.label.trim().to_string();
                if opt.label.is_empty() {
                    return Err("Choice option labels cannot be empty.".to_string());
                }
                if !(1..=3).contains(&opt.score) {
                    opt.score = 2;
                }
            }
        }
    }

    let base = app_data_path(&app)?;
    save_config_file(&base, &config)?;

    let today_naive = local_today_naive();
    let cycle = load_or_init_cycle(&base, &config, today_naive)?;

    Ok(BootstrapPayload {
        today: today_naive.format("%Y-%m-%d").to_string(),
        config,
        cycle,
        data_dir: base.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub fn get_calendar_year(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    year: i32,
) -> Result<std::collections::HashMap<String, DayRecord>, String> {
    if !(1900..=2200).contains(&year) {
        return Err("Choose a year between 1900 and 2200.".to_string());
    }
    let _guard = lock.0.lock().map_err(|_| "Storage lock poisoned.")?;
    let base = app_data_path(&app)?;
    load_year_days(&base, year)
}

#[tauri::command]
pub fn add_trace(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    input: AddTraceInput,
) -> Result<DayRecord, String> {
    let _guard = lock.0.lock().map_err(|_| "Storage lock poisoned.")?;
    let today = ensure_today(&input.date)?;
    let content = input.content.trim().to_string();
    if content.is_empty() && input.attachments.is_empty() {
        return Err("Write a note or attach an image before saving.".to_string());
    }
    if content.chars().count() > MAX_TRACE_CHARS {
        return Err(format!("Trace exceeds {MAX_TRACE_CHARS} characters."));
    }

    let expected_prefix = format!("{today}/");
    for att in &input.attachments {
        validate_relative_attachment_path(&att.relative_path)?;
        if !att.relative_path.starts_with(&expected_prefix) {
            return Err("Attachments must belong to today's folder.".to_string());
        }
    }

    let base = app_data_path(&app)?;
    let config = load_config(&base)?;
    ensure_launch_unlocked(&today, config.language.as_deref())?;
    let mut cycle = load_or_init_cycle(&base, &config, local_today_naive())?;
    let now_rfc = Local::now().to_rfc3339();

    let entry = TraceEntry {
        id: Uuid::new_v4().to_string(),
        content,
        created_at: now_rfc.clone(),
        updated_at: now_rfc,
        mood: input.mood,
        tags: normalize_tags(input.tags),
        highlighted: input.highlighted,
        attachments: input.attachments,
    };

    let day = cycle
        .days
        .entry(today.clone())
        .or_insert_with(|| empty_day(&today));
    day.traces.push(entry);
    let result = day.clone();
    save_cycle_file(&base, &cycle)?;
    Ok(result)
}

#[tauri::command]
pub fn update_trace(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    input: UpdateTraceInput,
) -> Result<DayRecord, String> {
    let _guard = lock.0.lock().map_err(|_| "Storage lock poisoned.")?;
    let today = ensure_today(&input.date)?;
    let content = input.content.trim().to_string();
    if content.chars().count() > MAX_TRACE_CHARS {
        return Err(format!("Trace exceeds {MAX_TRACE_CHARS} characters."));
    }

    let base = app_data_path(&app)?;
    let config = load_config(&base)?;
    ensure_launch_unlocked(&today, config.language.as_deref())?;
    let mut cycle = load_or_init_cycle(&base, &config, local_today_naive())?;

    let day = cycle
        .days
        .get_mut(&today)
        .ok_or_else(|| "No traces found for today.".to_string())?;
    let trace = day
        .traces
        .iter_mut()
        .find(|t| t.id == input.trace_id)
        .ok_or_else(|| "Trace entry not found.".to_string())?;

    if content.is_empty() && trace.attachments.is_empty() {
        return Err("Trace cannot be empty without an image attachment.".to_string());
    }

    trace.content = content;
    trace.mood = input.mood;
    trace.tags = normalize_tags(input.tags);
    trace.highlighted = input.highlighted;
    trace.updated_at = Local::now().to_rfc3339();

    let result = day.clone();
    save_cycle_file(&base, &cycle)?;
    Ok(result)
}

#[tauri::command]
pub fn delete_trace(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    date: String,
    trace_id: String,
) -> Result<DayRecord, String> {
    let _guard = lock.0.lock().map_err(|_| "Storage lock poisoned.")?;
    let today = ensure_today(&date)?;

    let base = app_data_path(&app)?;
    let config = load_config(&base)?;
    ensure_launch_unlocked(&today, config.language.as_deref())?;
    let mut cycle = load_or_init_cycle(&base, &config, local_today_naive())?;

    let mut orphaned_paths = Vec::new();
    let result = if let Some(day) = cycle.days.get_mut(&today) {
        let Some(pos) = day.traces.iter().position(|t| t.id == trace_id) else {
            return Err("Trace entry not found.".to_string());
        };
        let removed = day.traces.remove(pos);
        let still_used: HashSet<String> = day
            .traces
            .iter()
            .flat_map(|t| t.attachments.iter().map(|a| a.relative_path.clone()))
            .collect();
        for att in removed.attachments {
            if !still_used.contains(&att.relative_path) {
                orphaned_paths.push(att.relative_path);
            }
        }
        let snapshot = day.clone();
        if day.traces.is_empty()
            && day.manual_level.is_none()
            && day.audit.is_none()
            && day.chat_messages.is_empty()
        {
            cycle.days.remove(&today);
            empty_day(&today)
        } else {
            snapshot
        }
    } else {
        return Err("No traces found for today.".to_string());
    };

    save_cycle_file(&base, &cycle)?;
    for rel in orphaned_paths {
        remove_attachment_if_exists(&base, &rel);
    }
    Ok(result)
}

#[tauri::command]
pub fn set_manual_level(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    date: String,
    level: Option<u8>,
) -> Result<DayRecord, String> {
    let _guard = lock.0.lock().map_err(|_| "Storage lock poisoned.")?;
    let today = ensure_today(&date)?;
    if let Some(val) = level {
        if !(1..=3).contains(&val) {
            return Err("Manual level must be 1, 2, or 3.".to_string());
        }
    }

    let base = app_data_path(&app)?;
    let config = load_config(&base)?;
    ensure_launch_unlocked(&today, config.language.as_deref())?;
    let mut cycle = load_or_init_cycle(&base, &config, local_today_naive())?;

    let day = cycle
        .days
        .entry(today.clone())
        .or_insert_with(|| empty_day(&today));
    day.manual_level = level;

    let result = if day.traces.is_empty()
        && day.manual_level.is_none()
        && day.audit.is_none()
        && day.chat_messages.is_empty()
    {
        cycle.days.remove(&today);
        empty_day(&today)
    } else {
        day.clone()
    };

    save_cycle_file(&base, &cycle)?;
    Ok(result)
}

#[tauri::command]
pub fn save_image_attachment(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    input: SaveImageInput,
) -> Result<AttachmentRef, String> {
    let _guard = lock.0.lock().map_err(|_| "Storage lock poisoned.")?;
    let today = ensure_today(&input.date)?;
    let bytes = BASE64
        .decode(input.data_base64.trim())
        .map_err(|_| "Invalid base64 image payload.".to_string())?;
    let base = app_data_path(&app)?;
    let config = load_config(&base)?;
    ensure_launch_unlocked(&today, config.language.as_deref())?;
    let relative_path = save_image_bytes(&base, &today, &input.mime_type, &bytes)?;

    Ok(AttachmentRef {
        id: Uuid::new_v4().to_string(),
        relative_path,
        mime_type: input.mime_type,
        width: input.width,
        height: input.height,
        created_at: Local::now().to_rfc3339(),
    })
}

#[tauri::command]
pub fn read_image_data_url(app: AppHandle, relative_path: String) -> Result<String, String> {
    let base = app_data_path(&app)?;
    read_image_as_data_url(&base, &relative_path)
}

#[tauri::command]
pub async fn run_daily_audit(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    input: RunDailyAuditInput,
) -> Result<DailyAuditOutcome, String> {
    let today = ensure_today(&input.date)?;
    let any_response_text = input
        .answers
        .responses
        .iter()
        .any(|r| !r.question.trim().is_empty() && !r.answer.trim().is_empty());
    let any_template_text = any_response_text
        || [
            &input.answers.accomplished,
            &input.answers.sleep,
            &input.answers.nutrition,
            &input.answers.highlight_or_blocker,
            &input.answers.overall_vibe,
        ]
        .iter()
        .any(|s| !s.trim().is_empty());

    // Snapshot config, today's traces, and chat history before releasing the mutex for async network I/O.
    let (base, ai_cfg, language, existing_traces, existing_chat, existing_manual) = {
        let _guard = lock.0.lock().map_err(|_| "Storage lock poisoned.")?;
        let base = app_data_path(&app)?;
        let config = load_config(&base)?;
        ensure_launch_unlocked(&today, config.language.as_deref())?;
        let cycle = load_or_init_cycle(&base, &config, local_today_naive())?;
        let (traces, chat, manual) = cycle
            .days
            .get(&today)
            .map(|d| (d.traces.clone(), d.chat_messages.clone(), d.manual_level))
            .unwrap_or_default();
        (base, config.ai, config.language, traces, chat, manual)
    };

    if !any_template_text && existing_traces.is_empty() && existing_chat.is_empty() {
        return Err(
            "Write at least one trace, send a /chat note, or complete /template before running an audit."
                .to_string(),
        );
    }

    let (audit, warning) = if ai_cfg.api_key.trim().is_empty() {
        (
            build_offline_audit(
                &input.answers,
                &existing_traces,
                &existing_chat,
                input.manual_level,
                existing_manual,
                language.as_deref(),
            ),
            None,
        )
    } else {
        match request_daily_audit(
            &ai_cfg,
            language.as_deref(),
            &input.answers,
            &existing_traces,
            &existing_chat,
        )
        .await
        {
            Ok(result) => (result, None),
            Err(err_msg) => (
                build_offline_audit(
                    &input.answers,
                    &existing_traces,
                    &existing_chat,
                    input.manual_level,
                    existing_manual,
                    language.as_deref(),
                ),
                Some(err_msg),
            ),
        }
    };

    let day_record = {
        let _guard = lock.0.lock().map_err(|_| "Storage lock poisoned.")?;
        let config = load_config(&base)?;
        let mut cycle = load_or_init_cycle(&base, &config, local_today_naive())?;
        let day = cycle
            .days
            .entry(today.clone())
            .or_insert_with(|| empty_day(&today));
        day.audit = Some(audit);
        let snapshot = day.clone();
        save_cycle_file(&base, &cycle)?;
        snapshot
    };

    Ok(DailyAuditOutcome {
        day: day_record,
        warning,
    })
}

#[tauri::command]
pub async fn send_chat_message(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    input: SendChatMessageInput,
) -> Result<SendChatOutcome, String> {
    let today = ensure_today(&input.date)?;
    let content = input.message.trim().to_string();
    if content.is_empty() {
        return Err("Write a message before sending.".to_string());
    }
    if content.chars().count() > 4_000 {
        return Err("Chat message exceeds 4,000 characters.".to_string());
    }

    // Persist the user's message immediately so it is never lost if offline or if the provider errors.
    let (base, ai_cfg, language, traces, prior_history, day_after_user) = {
        let _guard = lock.0.lock().map_err(|_| "Storage lock poisoned.")?;
        let base = app_data_path(&app)?;
        let config = load_config(&base)?;
        ensure_launch_unlocked(&today, config.language.as_deref())?;
        let mut cycle = load_or_init_cycle(&base, &config, local_today_naive())?;
        let day = cycle
            .days
            .entry(today.clone())
            .or_insert_with(|| empty_day(&today));
        let prior = day.chat_messages.clone();
        let traces_snap = day.traces.clone();
        day.chat_messages.push(ChatMessage {
            id: Uuid::new_v4().to_string(),
            role: "user".to_string(),
            content: content.clone(),
            timestamp: Local::now().to_rfc3339(),
        });
        let snapshot = day.clone();
        save_cycle_file(&base, &cycle)?;
        (base, config.ai, config.language, traces_snap, prior, snapshot)
    };

    if ai_cfg.api_key.trim().is_empty() {
        let warning = if matches!(language.as_deref().map(str::trim), Some("id")) {
            "API key belum diatur. Pesanmu tersimpan di catatan hari ini; tambahkan key di Pengaturan untuk mendapat balasan AI."
        } else {
            "No API key configured. Your message was saved to today's log; add a key in Settings to get AI replies."
        };
        return Ok(SendChatOutcome {
            day: day_after_user,
            reply: None,
            warning: Some(warning.to_string()),
        });
    }

    match request_chat_reply(
        &ai_cfg,
        language.as_deref(),
        &traces,
        &prior_history,
        &content,
    )
    .await
    {
        Ok(reply_text) => {
            let assistant_msg = ChatMessage {
                id: Uuid::new_v4().to_string(),
                role: "assistant".to_string(),
                content: reply_text,
                timestamp: Local::now().to_rfc3339(),
            };
            let day_after_reply = {
                let _guard = lock.0.lock().map_err(|_| "Storage lock poisoned.")?;
                let config = load_config(&base)?;
                let mut cycle = load_or_init_cycle(&base, &config, local_today_naive())?;
                let day = cycle
                    .days
                    .entry(today.clone())
                    .or_insert_with(|| empty_day(&today));
                day.chat_messages.push(assistant_msg.clone());
                let snapshot = day.clone();
                save_cycle_file(&base, &cycle)?;
                snapshot
            };
            Ok(SendChatOutcome {
                day: day_after_reply,
                reply: Some(assistant_msg),
                warning: None,
            })
        }
        Err(err_msg) => Ok(SendChatOutcome {
            day: day_after_user,
            reply: None,
            warning: Some(err_msg),
        }),
    }
}

#[tauri::command]
pub async fn generate_annual_recap(
    app: AppHandle,
    lock: State<'_, StorageLock>,
    cycle_id: String,
    force_refresh: bool,
) -> Result<RecapOutcome, String> {
    validate_cycle_id(&cycle_id)?;

    let (base, ai_cfg, language, cycle) = {
        let _guard = lock.0.lock().map_err(|_| "Storage lock poisoned.")?;
        let base = app_data_path(&app)?;
        let config = load_config(&base)?;
        ensure_launch_unlocked(&local_today_str(), config.language.as_deref())?;
        let cycle = load_or_init_cycle(&base, &config, local_today_naive())?;
        if cycle.cycle_id != cycle_id {
            return Err("Requested cycle does not match the active cycle.".to_string());
        }
        if !force_refresh {
            if let Some(cached) = cycle.recap.clone() {
                return Ok(RecapOutcome {
                    recap: cached,
                    warning: None,
                });
            }
        }
        (base, config.ai, config.language, cycle)
    };

    let (recap, warning) = if ai_cfg.api_key.trim().is_empty() {
        (build_offline_recap(&cycle), None)
    } else {
        match request_annual_recap(&ai_cfg, language.as_deref(), &cycle).await {
            Ok(result) => (result, None),
            Err(err_msg) => (build_offline_recap(&cycle), Some(err_msg)),
        }
    };

    {
        let _guard = lock.0.lock().map_err(|_| "Storage lock poisoned.")?;
        let config = load_config(&base)?;
        let mut fresh = load_or_init_cycle(&base, &config, local_today_naive())?;
        if fresh.cycle_id != cycle_id {
            return Err("Active cycle changed before saving recap.".to_string());
        }
        fresh.recap = Some(recap.clone());
        save_cycle_file(&base, &fresh)?;
    }

    Ok(RecapOutcome { recap, warning })
}

#[tauri::command]
pub async fn test_ai_connection(input: AiConfig) -> Result<String, String> {
    let cleaned = AiConfig {
        provider: input.provider,
        api_key: input.api_key.trim().to_string(),
        model: input.model.trim().to_string(),
    };
    test_provider_connection(&cleaned).await
}

#[tauri::command]
pub fn save_recap_png(
    app: AppHandle,
    filename: String,
    data_base64: String,
) -> Result<SavePngOutcome, String> {
    validate_png_filename(&filename)?;
    let bytes = BASE64
        .decode(data_base64.trim())
        .map_err(|_| "Invalid base64 PNG data.".to_string())?;
    if bytes.is_empty() || bytes.len() > MAX_PNG_BYTES {
        return Err("Exported PNG size is invalid.".to_string());
    }
    if bytes.len() < 8 || bytes[..8] != [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A] {
        return Err("Export payload is not a valid PNG.".to_string());
    }

    let target_dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().app_data_dir().map(|d| d.join("exports")))
        .map_err(|e| format!("Failed to resolve export folder: {e}"))?;
    fs::create_dir_all(&target_dir)
        .map_err(|e| format!("Failed to create export folder: {e}"))?;

    let target_path = target_dir.join(&filename);
    fs::write(&target_path, bytes).map_err(|e| format!("Failed to write PNG: {e}"))?;

    Ok(SavePngOutcome {
        saved_path: target_path.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub fn open_data_dir(app: AppHandle) -> Result<(), String> {
    let base = app_data_path(&app)?;
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(&base)
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&base)
            .spawn()
            .map_err(|e| format!("Failed to open Finder: {e}"))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&base)
            .spawn()
            .map_err(|e| format!("Failed to open file manager: {e}"))?;
    }
    Ok(())
}
