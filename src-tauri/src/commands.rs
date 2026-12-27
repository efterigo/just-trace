use crate::ai::{
    build_offline_audit, build_offline_recap, is_provider_configured, request_annual_recap,
    request_chat_reply, request_daily_audit, test_provider_connection, GoalProfile,
};
use crate::models::{
    AddTraceInput, AiConfig, AttachmentRef, BootstrapPayload, ChatMessage, DailyAuditOutcome,
    DayRecord, RecapOutcome, RunDailyAuditInput, SaveImageInput, SavePngOutcome,
    SendChatMessageInput, SendChatOutcome, TraceEntry, UpdateTraceInput, UserConfig,
    SCHEMA_VERSION,
};
use crate::storage::{
    ensure_dirs, ensure_launch_unlocked, ensure_today_localized, is_id_language,
    is_valid_month_day, load_config, load_or_init_cycle, load_year_days, local_today_naive,
    local_today_str, localized_msg, read_image_as_data_url, remove_attachment_if_exists,
    save_config_file, save_cycle_file, save_image_bytes_localized,
    validate_relative_attachment_path, StorageLock,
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
const MAX_GOALS: usize = 3;
const MAX_GOAL_CHARS: usize = 120;
const MAX_PROFILE_NOTE_CHARS: usize = 300;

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

fn app_language_hint(app: &AppHandle) -> Option<String> {
    let base = app_data_path(app).ok()?;
    load_config(&base).ok().and_then(|c| c.language)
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
    let lang = config.language.as_deref();
    let handle = config.handle.trim().to_string();
    if handle.is_empty() || handle.chars().count() > 40 {
        return Err(localized_msg(
            lang,
            "Handle must be between 1 and 40 characters.",
            "Nama harus terdiri dari 1 hingga 40 karakter.",
        )
        .to_string());
    }
    if !is_valid_month_day(config.cycle_start_month, config.cycle_start_day) {
        return Err(localized_msg(
            lang,
            "Choose a valid cycle start month and day.",
            "Pilih bulan dan tanggal mulai siklus yang valid.",
        )
        .to_string());
    }

    config.schema_version = SCHEMA_VERSION;
    config.handle = handle;
    config.ai.api_key = config.ai.api_key.trim().to_string();
    config.ai.model = config.ai.model.trim().to_string();

    if config.template_questions.len() > 20 {
        return Err(localized_msg(
            lang,
            "Template can have at most 20 questions.",
            "Template maksimal memiliki 20 pertanyaan.",
        )
        .to_string());
    }
    for q in &mut config.template_questions {
        q.id = q.id.trim().to_string();
        if q.id.is_empty() {
            q.id = Uuid::new_v4().to_string();
        }
        q.prompt = q.prompt.trim().to_string();
        if q.prompt.is_empty() {
            return Err(localized_msg(
                lang,
                "Each template question must have a non-empty prompt.",
                "Setiap pertanyaan template harus memiliki isi.",
            )
            .to_string());
        }
        if q.kind != "choice" && q.kind != "text" {
            return Err(localized_msg(
                lang,
                "Template question type must be 'choice' or 'text'.",
                "Tipe pertanyaan template harus 'choice' atau 'text'.",
            )
            .to_string());
        }
        if q.kind == "choice" {
            let opts = q.options.as_mut().ok_or_else(|| {
                localized_msg(
                    lang,
                    "Choice questions require options.",
                    "Pertanyaan pilihan membutuhkan opsi.",
                )
                .to_string()
            })?;
            if opts.is_empty() || opts.len() > 3 {
                return Err(localized_msg(
                    lang,
                    "Choice questions must have between 1 and 3 options.",
                    "Pertanyaan pilihan harus memiliki 1 hingga 3 opsi.",
                )
                .to_string());
            }
            for opt in opts.iter_mut() {
                opt.key = opt.key.trim().to_uppercase();
                opt.label = opt.label.trim().to_string();
                if opt.label.is_empty() {
                    return Err(localized_msg(
                        lang,
                        "Choice option labels cannot be empty.",
                        "Label opsi pilihan tidak boleh kosong.",
                    )
                    .to_string());
                }
                if !(1..=3).contains(&opt.score) {
                    opt.score = 2;
                }
            }
        }
    }

    let cleaned_goals: Vec<String> = config
        .goals
        .iter()
        .map(|g| g.trim().to_string())
        .filter(|g| !g.is_empty())
        .collect();
    if cleaned_goals.len() > MAX_GOALS {
        return Err(localized_msg(
            lang,
            "You can set at most 3 goals.",
            "Kamu bisa mengisi maksimal 3 target.",
        )
        .to_string());
    }
    if cleaned_goals.iter().any(|g| g.chars().count() > MAX_GOAL_CHARS) {
        return Err(if is_id_language(lang) {
            format!("Setiap target maksimal {MAX_GOAL_CHARS} karakter.")
        } else {
            format!("Each goal must be {MAX_GOAL_CHARS} characters or fewer.")
        });
    }
    config.goals = cleaned_goals;

    config.recovery = config
        .recovery
        .take()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if config
        .recovery
        .as_deref()
        .is_some_and(|s| s.chars().count() > MAX_PROFILE_NOTE_CHARS)
    {
        return Err(if is_id_language(lang) {
            format!("Catatan pemulihan maksimal {MAX_PROFILE_NOTE_CHARS} karakter.")
        } else {
            format!("Recovery note must be {MAX_PROFILE_NOTE_CHARS} characters or fewer.")
        });
    }

    config.distraction = config
        .distraction
        .take()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if config
        .distraction
        .as_deref()
        .is_some_and(|s| s.chars().count() > MAX_PROFILE_NOTE_CHARS)
    {
        return Err(if is_id_language(lang) {
            format!("Catatan distraksi maksimal {MAX_PROFILE_NOTE_CHARS} karakter.")
        } else {
            format!("Distraction note must be {MAX_PROFILE_NOTE_CHARS} characters or fewer.")
        });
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
    let base = app_data_path(&app)?;
    let config = load_config(&base)?;
    let lang = config.language.as_deref();
    let today = ensure_today_localized(&input.date, lang)?;
    ensure_launch_unlocked(&today, lang)?;
    let content = input.content.trim().to_string();
    if content.is_empty() && input.attachments.is_empty() {
        return Err(localized_msg(
            lang,
            "Write a note or attach an image before saving.",
            "Tulis catatan atau lampirkan gambar sebelum menyimpan.",
        )
        .to_string());
    }
    if content.chars().count() > MAX_TRACE_CHARS {
        return Err(if is_id_language(lang) {
            format!("Jejak melebihi batas {MAX_TRACE_CHARS} karakter.")
        } else {
            format!("Trace exceeds {MAX_TRACE_CHARS} characters.")
        });
    }

    let expected_prefix = format!("{today}/");
    for att in &input.attachments {
        validate_relative_attachment_path(&att.relative_path)?;
        if !att.relative_path.starts_with(&expected_prefix) {
            return Err(localized_msg(
                lang,
                "Attachments must belong to today's folder.",
                "Lampiran harus berasal dari folder hari ini.",
            )
            .to_string());
        }
    }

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
    let base = app_data_path(&app)?;
    let config = load_config(&base)?;
    let lang = config.language.as_deref();
    let today = ensure_today_localized(&input.date, lang)?;
    ensure_launch_unlocked(&today, lang)?;
    let content = input.content.trim().to_string();
    if content.chars().count() > MAX_TRACE_CHARS {
        return Err(if is_id_language(lang) {
            format!("Jejak melebihi batas {MAX_TRACE_CHARS} karakter.")
        } else {
            format!("Trace exceeds {MAX_TRACE_CHARS} characters.")
        });
    }

    let mut cycle = load_or_init_cycle(&base, &config, local_today_naive())?;

    let day = cycle.days.get_mut(&today).ok_or_else(|| {
        localized_msg(
            lang,
            "No traces found for today.",
            "Belum ada jejak untuk hari ini.",
        )
        .to_string()
    })?;
    let trace = day
        .traces
        .iter_mut()
        .find(|t| t.id == input.trace_id)
        .ok_or_else(|| {
            localized_msg(lang, "Trace entry not found.", "Jejak tidak ditemukan.").to_string()
        })?;

    if content.is_empty() && trace.attachments.is_empty() {
        return Err(localized_msg(
            lang,
            "Trace cannot be empty without an image attachment.",
            "Jejak tidak boleh kosong tanpa lampiran gambar.",
        )
        .to_string());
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
    let base = app_data_path(&app)?;
    let config = load_config(&base)?;
    let lang = config.language.as_deref();
    let today = ensure_today_localized(&date, lang)?;
    ensure_launch_unlocked(&today, lang)?;
    let mut cycle = load_or_init_cycle(&base, &config, local_today_naive())?;

    let mut orphaned_paths = Vec::new();
    let result = if let Some(day) = cycle.days.get_mut(&today) {
        let Some(pos) = day.traces.iter().position(|t| t.id == trace_id) else {
            return Err(localized_msg(lang, "Trace entry not found.", "Jejak tidak ditemukan.").to_string());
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
        return Err(localized_msg(
            lang,
            "No traces found for today.",
            "Belum ada jejak untuk hari ini.",
        )
        .to_string());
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
    let base = app_data_path(&app)?;
    let config = load_config(&base)?;
    let lang = config.language.as_deref();
    let today = ensure_today_localized(&date, lang)?;
    ensure_launch_unlocked(&today, lang)?;
    if let Some(val) = level {
        if !(1..=3).contains(&val) {
            return Err(localized_msg(
                lang,
                "Manual level must be 1, 2, or 3.",
                "Level manual harus bernilai 1, 2, atau 3.",
            )
            .to_string());
        }
    }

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
    let base = app_data_path(&app)?;
    let config = load_config(&base)?;
    let lang = config.language.as_deref();
    let today = ensure_today_localized(&input.date, lang)?;
    ensure_launch_unlocked(&today, lang)?;
    let bytes = BASE64
        .decode(input.data_base64.trim())
        .map_err(|_| {
            localized_msg(
                lang,
                "Invalid base64 image payload.",
                "Data gambar base64 tidak valid.",
            )
            .to_string()
        })?;
    let relative_path = save_image_bytes_localized(&base, &today, &input.mime_type, &bytes, lang)?;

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
    let (today, base, ai_cfg, language, goal_profile, existing_traces, existing_chat, existing_manual) = {
        let _guard = lock.0.lock().map_err(|_| "Storage lock poisoned.")?;
        let base = app_data_path(&app)?;
        let config = load_config(&base)?;
        let lang = config.language.as_deref();
        let today = ensure_today_localized(&input.date, lang)?;
        ensure_launch_unlocked(&today, lang)?;
        let cycle = load_or_init_cycle(&base, &config, local_today_naive())?;
        let (traces, chat, manual) = cycle
            .days
            .get(&today)
            .map(|d| (d.traces.clone(), d.chat_messages.clone(), d.manual_level))
            .unwrap_or_default();
        let profile = GoalProfile::from_config(&config);
        (today, base, config.ai, config.language, profile, traces, chat, manual)
    };

    if !any_template_text && existing_traces.is_empty() && existing_chat.is_empty() {
        return Err(localized_msg(
            language.as_deref(),
            "Write at least one trace, send a /chat note, or complete /template before running an audit.",
            "Tulis setidaknya satu jejak, kirim catatan /chat, atau lengkapi /template sebelum menjalankan audit.",
        )
        .to_string());
    }

    let (audit, warning) = if !is_provider_configured(&ai_cfg) {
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
            &goal_profile,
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
    let content = input.message.trim().to_string();

    // Persist the user's message immediately so it is never lost if offline or if the provider errors.
    let (today, base, ai_cfg, language, goal_profile, traces, prior_history, day_after_user) = {
        let _guard = lock.0.lock().map_err(|_| "Storage lock poisoned.")?;
        let base = app_data_path(&app)?;
        let config = load_config(&base)?;
        let lang = config.language.as_deref();
        let today = ensure_today_localized(&input.date, lang)?;
        ensure_launch_unlocked(&today, lang)?;
        if content.is_empty() {
            return Err(localized_msg(
                lang,
                "Write a message before sending.",
                "Tulis pesan sebelum mengirim.",
            )
            .to_string());
        }
        if content.chars().count() > 4_000 {
            return Err(localized_msg(
                lang,
                "Chat message exceeds 4,000 characters.",
                "Pesan obrolan melebihi 4.000 karakter.",
            )
            .to_string());
        }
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
        let profile = GoalProfile::from_config(&config);
        (
            today,
            base,
            config.ai,
            config.language,
            profile,
            traces_snap,
            prior,
            snapshot,
        )
    };

    if !is_provider_configured(&ai_cfg) {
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
        &goal_profile,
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
            return Err(localized_msg(
                config.language.as_deref(),
                "Requested cycle does not match the active cycle.",
                "Siklus yang diminta tidak sesuai dengan siklus aktif.",
            )
            .to_string());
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

    let (recap, warning) = if !is_provider_configured(&ai_cfg) {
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
            return Err(localized_msg(
                config.language.as_deref(),
                "Active cycle changed before saving recap.",
                "Siklus aktif berubah sebelum rekap disimpan.",
            )
            .to_string());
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
    let lang = app_language_hint(&app);
    let lang_ref = lang.as_deref();
    validate_png_filename(&filename)?;
    let bytes = BASE64
        .decode(data_base64.trim())
        .map_err(|_| localized_msg(lang_ref, "Invalid base64 PNG data.", "Data PNG base64 tidak valid.").to_string())?;
    if bytes.is_empty() || bytes.len() > MAX_PNG_BYTES {
        return Err(localized_msg(
            lang_ref,
            "Exported PNG size is invalid.",
            "Ukuran file PNG ekspor tidak valid.",
        )
        .to_string());
    }
    if bytes.len() < 8 || bytes[..8] != [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A] {
        return Err(localized_msg(
            lang_ref,
            "Export payload is not a valid PNG.",
            "Data ekspor bukan file PNG yang valid.",
        )
        .to_string());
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
