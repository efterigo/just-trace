use crate::models::{CycleData, DayRecord, UserConfig, SCHEMA_VERSION};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use chrono::{Datelike, Local, NaiveDate};
use serde::Serialize;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use uuid::Uuid;

pub const MAX_IMAGE_BYTES: usize = 10 * 1024 * 1024;
pub const LAUNCH_UNLOCK_DATE: &str = "2026-12-26";

pub fn is_id_language(language: Option<&str>) -> bool {
    matches!(language.map(str::trim), Some(lang) if lang.eq_ignore_ascii_case("id"))
}

pub fn localized_msg<'a>(language: Option<&str>, en: &'a str, id: &'a str) -> &'a str {
    if is_id_language(language) {
        id
    } else {
        en
    }
}

pub fn is_launch_locked_date(local_date: &str) -> bool {
    local_date < LAUNCH_UNLOCK_DATE
}

pub fn ensure_launch_unlocked(local_date: &str, language: Option<&str>) -> Result<(), String> {
    if is_launch_locked_date(local_date) {
        if is_id_language(language) {
            return Err(format!(
                "Just Trace akan resmi dibuka pada {LAUNCH_UNLOCK_DATE} pukul 00:00. Pengaturan tetap dapat diubah sekarang."
            ));
        }
        return Err(format!(
            "Just Trace officially unlocks on {LAUNCH_UNLOCK_DATE} at 00:00. Settings remain available now."
        ));
    }
    Ok(())
}

#[derive(Default)]
pub struct StorageLock(pub Mutex<()>);

pub fn local_today_naive() -> NaiveDate {
    Local::now().date_naive()
}

pub fn local_today_str() -> String {
    local_today_naive().format("%Y-%m-%d").to_string()
}

pub fn ensure_today(date: &str) -> Result<String, String> {
    ensure_today_localized(date, None)
}

pub fn ensure_today_localized(date: &str, language: Option<&str>) -> Result<String, String> {
    let today = local_today_str();
    if date == today {
        Ok(today)
    } else if is_id_language(language) {
        Err(format!(
            "Tanggal lampau dan masa depan dikunci. Perubahan hanya diizinkan untuk hari ini ({today})."
        ))
    } else {
        Err(format!(
            "Past and future dates are locked. Changes are only allowed for today ({today})."
        ))
    }
}

pub fn cycle_date_in_year(year: i32, month: u8, day: u8) -> NaiveDate {
    if let Some(d) = NaiveDate::from_ymd_opt(year, u32::from(month), u32::from(day)) {
        return d;
    }
    // Clamp Feb 29 start dates to Feb 28 in non-leap years.
    NaiveDate::from_ymd_opt(year, u32::from(month), 28)
        .expect("month validated to 1..=12 before cycle calculation")
}

pub fn compute_cycle_bounds(
    today: NaiveDate,
    cycle_start_month: u8,
    cycle_start_day: u8,
) -> (NaiveDate, NaiveDate, String) {
    let this_year_start = cycle_date_in_year(today.year(), cycle_start_month, cycle_start_day);
    let (start, next_start) = if today >= this_year_start {
        (
            this_year_start,
            cycle_date_in_year(today.year() + 1, cycle_start_month, cycle_start_day),
        )
    } else {
        (
            cycle_date_in_year(today.year() - 1, cycle_start_month, cycle_start_day),
            this_year_start,
        )
    };
    let end = next_start
        .pred_opt()
        .expect("next cycle start has a valid preceding day");
    let cycle_id = format!("{}_{}", start.format("%Y-%m-%d"), end.format("%Y-%m-%d"));
    (start, end, cycle_id)
}

pub fn format_cycle_label(start_date: &str, end_date: &str) -> String {
    let start_year = start_date.get(0..4).unwrap_or("2026");
    let end_year = end_date.get(0..4).unwrap_or(start_year);
    if start_year == end_year {
        start_year.to_string()
    } else {
        format!("{start_year}/{end_year}")
    }
}

pub fn is_valid_month_day(month: u8, day: u8) -> bool {
    if !(1..=12).contains(&month) || day == 0 {
        return false;
    }
    // Year 2024 is a leap year so Feb 29 is accepted as a custom cycle start date.
    NaiveDate::from_ymd_opt(2024, u32::from(month), u32::from(day)).is_some()
}

pub fn validate_relative_attachment_path(rel: &str) -> Result<(), String> {
    if rel.contains('\\') || rel.contains("..") || rel.starts_with('/') {
        return Err("Invalid attachment path.".to_string());
    }
    let mut parts = rel.split('/');
    let date_part = parts.next().ok_or("Invalid attachment path.")?;
    let file_part = parts.next().ok_or("Invalid attachment path.")?;
    if parts.next().is_some() {
        return Err("Invalid attachment path.".to_string());
    }
    if date_part.len() != 10 || NaiveDate::parse_from_str(date_part, "%Y-%m-%d").is_err() {
        return Err("Invalid attachment date folder.".to_string());
    }
    let (stem, ext) = file_part
        .rsplit_once('.')
        .ok_or("Attachment filename must include an extension.")?;
    if stem.is_empty()
        || !stem
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Invalid attachment filename.".to_string());
    }
    if !matches!(ext, "png" | "jpg" | "jpeg" | "webp") {
        return Err("Unsupported attachment extension.".to_string());
    }
    Ok(())
}

pub fn ensure_dirs(base: &Path) -> Result<(), String> {
    fs::create_dir_all(base.join("cycles"))
        .map_err(|e| format!("Failed to create cycles directory: {e}"))?;
    fs::create_dir_all(base.join("attachments"))
        .map_err(|e| format!("Failed to create attachments directory: {e}"))?;
    Ok(())
}

pub fn write_json_atomic<T: Serialize>(path: &Path, data: &T) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or("Target path has no parent directory.")?;
    fs::create_dir_all(parent).map_err(|e| format!("Failed to create directory: {e}"))?;

    let tmp_path = path.with_extension("json.tmp");
    let json = serde_json::to_vec_pretty(data)
        .map_err(|e| format!("Failed to serialize JSON: {e}"))?;

    {
        let mut file =
            File::create(&tmp_path).map_err(|e| format!("Failed to create temp file: {e}"))?;
        file.write_all(&json)
            .map_err(|e| format!("Failed to write temp file: {e}"))?;
        file.sync_all()
            .map_err(|e| format!("Failed to flush temp file: {e}"))?;
    }

    fs::rename(&tmp_path, path).map_err(|e| format!("Failed to commit JSON file: {e}"))?;
    Ok(())
}

pub fn config_path(base: &Path) -> PathBuf {
    base.join("config.json")
}

pub fn cycle_path(base: &Path, cycle_id: &str) -> PathBuf {
    base.join("cycles").join(format!("{cycle_id}.json"))
}

pub fn load_config(base: &Path) -> Result<UserConfig, String> {
    ensure_dirs(base)?;
    let path = config_path(base);
    if !path.exists() {
        return Ok(UserConfig::default());
    }
    let raw = fs::read_to_string(&path).map_err(|e| format!("Failed to read config.json: {e}"))?;
    let mut cfg: UserConfig =
        serde_json::from_str(&raw).map_err(|e| format!("Failed to parse config.json: {e}"))?;
    if !is_valid_month_day(cfg.cycle_start_month, cfg.cycle_start_day) {
        cfg.cycle_start_month = 1;
        cfg.cycle_start_day = 1;
    }
    Ok(cfg)
}

pub fn save_config_file(base: &Path, config: &UserConfig) -> Result<(), String> {
    ensure_dirs(base)?;
    write_json_atomic(&config_path(base), config)
}

pub fn load_or_init_cycle(
    base: &Path,
    config: &UserConfig,
    today: NaiveDate,
) -> Result<CycleData, String> {
    ensure_dirs(base)?;
    let (start, end, cycle_id) =
        compute_cycle_bounds(today, config.cycle_start_month, config.cycle_start_day);
    let expected_year = start.year() as u16;
    let path = cycle_path(base, &cycle_id);
    if path.exists() {
        let raw = fs::read_to_string(&path)
            .map_err(|e| format!("Failed to read cycle file {cycle_id}.json: {e}"))?;
        let mut cycle: CycleData = serde_json::from_str(&raw)
            .map_err(|e| format!("Failed to parse cycle file {cycle_id}.json: {e}"))?;
        if cycle.cycle_year < 1900 {
            cycle.cycle_year = expected_year;
        }
        return Ok(cycle);
    }

    let cycle = CycleData {
        schema_version: SCHEMA_VERSION,
        cycle_id,
        start_date: start.format("%Y-%m-%d").to_string(),
        end_date: end.format("%Y-%m-%d").to_string(),
        cycle_year: expected_year,
        days: HashMap::new(),
        recap: None,
    };
    Ok(cycle)
}

pub fn save_cycle_file(base: &Path, cycle: &CycleData) -> Result<(), String> {
    ensure_dirs(base)?;
    write_json_atomic(&cycle_path(base, &cycle.cycle_id), cycle)
}

fn day_weight(day: &DayRecord) -> usize {
    day.traces.len()
        + day.chat_messages.len()
        + usize::from(day.audit.is_some())
        + usize::from(day.manual_level.is_some())
}

/// Merges saved days for one calendar year across every cycle file, read-only.
pub fn load_year_days(base: &Path, year: i32) -> Result<HashMap<String, DayRecord>, String> {
    ensure_dirs(base)?;
    let prefix = format!("{year:04}-");
    let mut merged: HashMap<String, DayRecord> = HashMap::new();
    let entries = fs::read_dir(base.join("cycles"))
        .map_err(|e| format!("Failed to read cycles directory: {e}"))?;

    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        let Ok(raw) = fs::read_to_string(&path) else {
            continue;
        };
        // A single unreadable file must not hide the rest of the year.
        let Ok(cycle) = serde_json::from_str::<CycleData>(&raw) else {
            continue;
        };
        for (date, day) in cycle.days {
            if !date.starts_with(&prefix) {
                continue;
            }
            let keep_existing = merged
                .get(&date)
                .is_some_and(|existing| day_weight(existing) >= day_weight(&day));
            if !keep_existing {
                merged.insert(date, day);
            }
        }
    }
    Ok(merged)
}

fn extension_for_verified_image(
    mime_type: &str,
    bytes: &[u8],
    language: Option<&str>,
) -> Result<&'static str, String> {
    match mime_type {
        "image/png" => {
            if bytes.len() >= 8 && bytes[..8] == [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A] {
                Ok("png")
            } else {
                Err(localized_msg(
                    language,
                    "Image data does not match PNG signature.",
                    "Data gambar tidak sesuai dengan format PNG.",
                )
                .to_string())
            }
        }
        "image/jpeg" => {
            if bytes.len() >= 3 && bytes[..3] == [0xFF, 0xD8, 0xFF] {
                Ok("jpg")
            } else {
                Err(localized_msg(
                    language,
                    "Image data does not match JPEG signature.",
                    "Data gambar tidak sesuai dengan format JPEG.",
                )
                .to_string())
            }
        }
        "image/webp" => {
            if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
                Ok("webp")
            } else {
                Err(localized_msg(
                    language,
                    "Image data does not match WebP signature.",
                    "Data gambar tidak sesuai dengan format WebP.",
                )
                .to_string())
            }
        }
        _ => Err(localized_msg(
            language,
            "Unsupported image type. Use PNG, JPEG, or WebP.",
            "Tipe gambar tidak didukung. Gunakan PNG, JPEG, atau WebP.",
        )
        .to_string()),
    }
}

pub fn save_image_bytes(
    base: &Path,
    today: &str,
    mime_type: &str,
    bytes: &[u8],
) -> Result<String, String> {
    save_image_bytes_localized(base, today, mime_type, bytes, None)
}

pub fn save_image_bytes_localized(
    base: &Path,
    today: &str,
    mime_type: &str,
    bytes: &[u8],
    language: Option<&str>,
) -> Result<String, String> {
    if bytes.is_empty() {
        return Err(localized_msg(language, "Image data is empty.", "Data gambar kosong.").to_string());
    }
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err(localized_msg(
            language,
            "Image exceeds the 10 MB limit.",
            "Ukuran gambar melebihi batas 10 MB.",
        )
        .to_string());
    }
    let ext = extension_for_verified_image(mime_type, bytes, language)?;
    let folder = base.join("attachments").join(today);
    fs::create_dir_all(&folder)
        .map_err(|e| format!("Failed to create attachment folder: {e}"))?;

    let filename = format!("{}.{}", Uuid::new_v4(), ext);
    let full_path = folder.join(&filename);
    fs::write(&full_path, bytes).map_err(|e| format!("Failed to save image: {e}"))?;
    Ok(format!("{today}/{filename}"))
}

pub fn read_image_as_data_url(base: &Path, relative_path: &str) -> Result<String, String> {
    validate_relative_attachment_path(relative_path)?;
    let full_path = base.join("attachments").join(relative_path);
    let bytes = fs::read(&full_path).map_err(|e| format!("Failed to read attachment: {e}"))?;
    let mime = match relative_path.rsplit_once('.').map(|(_, ext)| ext) {
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        _ => return Err("Unsupported attachment extension.".to_string()),
    };
    Ok(format!("data:{mime};base64,{}", BASE64.encode(&bytes)))
}

pub fn remove_attachment_if_exists(base: &Path, relative_path: &str) {
    if validate_relative_attachment_path(relative_path).is_err() {
        return;
    }
    let full_path = base.join("attachments").join(relative_path);
    let _ = fs::remove_file(full_path);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cycle_bounds_calendar_year_and_custom_start() {
        let day = NaiveDate::from_ymd_opt(2026, 12, 24).unwrap();
        let (cal_start, cal_end, cal_id) = compute_cycle_bounds(day, 1, 1);
        assert_eq!(cal_start.format("%Y-%m-%d").to_string(), "2026-01-01");
        assert_eq!(cal_end.format("%Y-%m-%d").to_string(), "2026-12-31");
        assert_eq!(cal_id, "2026-01-01_2026-12-31");
        assert_eq!(format_cycle_label("2026-01-01", "2026-12-31"), "2026");

        let (start, end, id) = compute_cycle_bounds(day, 12, 26);
        assert_eq!(start.format("%Y-%m-%d").to_string(), "2025-12-26");
        assert_eq!(end.format("%Y-%m-%d").to_string(), "2026-12-25");
        assert_eq!(id, "2025-12-26_2026-12-25");
        assert_eq!(format_cycle_label("2025-12-26", "2026-12-25"), "2025/2026");

        let on_day = NaiveDate::from_ymd_opt(2026, 12, 26).unwrap();
        let (start2, end2, id2) = compute_cycle_bounds(on_day, 12, 26);
        assert_eq!(start2.format("%Y-%m-%d").to_string(), "2026-12-26");
        assert_eq!(end2.format("%Y-%m-%d").to_string(), "2027-12-25");
        assert_eq!(id2, "2026-12-26_2027-12-25");
    }

    #[test]
    fn cycle_bounds_leap_year_has_366_days() {
        let day = NaiveDate::from_ymd_opt(2024, 3, 10).unwrap();
        let (start, end, _) = compute_cycle_bounds(day, 1, 1);
        assert_eq!((end - start).num_days() + 1, 366);
    }

    #[test]
    fn feb_29_start_clamps_in_non_leap_year() {
        let clamped = cycle_date_in_year(2026, 2, 29);
        assert_eq!(clamped.format("%Y-%m-%d").to_string(), "2026-02-28");
        let leap = cycle_date_in_year(2028, 2, 29);
        assert_eq!(leap.format("%Y-%m-%d").to_string(), "2028-02-29");
    }

    #[test]
    fn validates_attachment_paths_strictly() {
        assert!(validate_relative_attachment_path("2026-12-24/abc-123_def.png").is_ok());
        assert!(validate_relative_attachment_path("2026-12-24/photo.webp").is_ok());
        assert!(validate_relative_attachment_path("../config.json").is_err());
        assert!(validate_relative_attachment_path("2026-12-24/../../secret.png").is_err());
        assert!(validate_relative_attachment_path("2026-12-24\\photo.png").is_err());
        assert!(validate_relative_attachment_path("/2026-12-24/photo.png").is_err());
        assert!(validate_relative_attachment_path("2026-12-24/script.exe").is_err());
    }

    #[test]
    fn ensure_today_rejects_past_and_future() {
        let today = local_today_naive();
        let yesterday = today.pred_opt().unwrap().format("%Y-%m-%d").to_string();
        let tomorrow = today.succ_opt().unwrap().format("%Y-%m-%d").to_string();
        let today_str = today.format("%Y-%m-%d").to_string();

        assert!(ensure_today(&today_str).is_ok());
        assert!(ensure_today(&yesterday).is_err());
        assert!(ensure_today(&tomorrow).is_err());
    }

    #[test]
    fn atomic_json_roundtrip_and_legacy_compat_works() {
        let dir = std::env::temp_dir().join(format!("just-trace-test-{}", Uuid::new_v4()));
        let cfg = UserConfig {
            onboarded: true,
            handle: "tester".to_string(),
            cycle_start_month: 1,
            cycle_start_day: 1,
            ..UserConfig::default()
        };
        save_config_file(&dir, &cfg).unwrap();
        let loaded = load_config(&dir).unwrap();
        assert_eq!(loaded.handle, "tester");
        assert_eq!(loaded.cycle_start_month, 1);
        assert_eq!(loaded.cycle_start_day, 1);

        // Verify legacy config.json and cycle files load cleanly without crashing.
        let legacy_cfg = r#"{"schemaVersion":1,"onboarded":true,"handle":"legacy","birthMonth":4,"birthDay":15,"cycleYearLabel":20,"ai":{"provider":"gemini","apiKey":"","model":"gemini-2.5-flash"}}"#;
        fs::write(config_path(&dir), legacy_cfg).unwrap();
        let migrated_cfg = load_config(&dir).unwrap();
        assert_eq!(migrated_cfg.handle, "legacy");
        assert_eq!(migrated_cfg.cycle_start_month, 4);
        assert_eq!(migrated_cfg.cycle_start_day, 15);
        assert!(migrated_cfg.template_questions.is_empty());

        // Verify custom templateQuestions persist through atomic config save/load.
        let mut with_questions = cfg;
        with_questions.template_questions = vec![crate::models::TemplateQuestion {
            id: "focus".to_string(),
            prompt: "Deep focus today?".to_string(),
            kind: "choice".to_string(),
            options: Some(vec![
                crate::models::TemplateOption {
                    key: "A".to_string(),
                    label: "3+ hours".to_string(),
                    score: 3,
                },
                crate::models::TemplateOption {
                    key: "B".to_string(),
                    label: "1-2 hours".to_string(),
                    score: 2,
                },
                crate::models::TemplateOption {
                    key: "C".to_string(),
                    label: "Distracted".to_string(),
                    score: 1,
                },
            ]),
            optional: None,
        }];
        save_config_file(&dir, &with_questions).unwrap();
        let reloaded = load_config(&dir).unwrap();
        assert_eq!(reloaded.template_questions.len(), 1);
        assert_eq!(reloaded.template_questions[0].prompt, "Deep focus today?");

        let legacy_cycle = r#"{"schemaVersion":1,"cycleId":"2026-04-15_2027-04-14","startDate":"2026-04-15","endDate":"2027-04-14","yearLabel":20,"days":{}}"#;
        fs::write(cycle_path(&dir, "2026-04-15_2027-04-14"), legacy_cycle).unwrap();
        let migrated_cycle = load_or_init_cycle(
            &dir,
            &migrated_cfg,
            NaiveDate::from_ymd_opt(2026, 12, 24).unwrap(),
        )
        .unwrap();
        assert_eq!(migrated_cycle.cycle_year, 2026);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn year_days_merge_across_custom_cycle_files() {
        let dir = std::env::temp_dir().join(format!("just-trace-year-{}", Uuid::new_v4()));
        ensure_dirs(&dir).unwrap();
        let day = |date: &str| {
            format!("\"{date}\":{{\"date\":\"{date}\",\"traces\":[],\"manualLevel\":2}}")
        };
        let a = format!(
            "{{\"cycleId\":\"2025-04-01_2026-03-31\",\"startDate\":\"2025-04-01\",\"endDate\":\"2026-03-31\",\"days\":{{{},{}}}}}",
            day("2025-12-30"),
            day("2026-02-10")
        );
        let b = format!(
            "{{\"cycleId\":\"2026-04-01_2027-03-31\",\"startDate\":\"2026-04-01\",\"endDate\":\"2027-03-31\",\"days\":{{{}}}}}",
            day("2026-05-05")
        );
        fs::write(cycle_path(&dir, "2025-04-01_2026-03-31"), a).unwrap();
        fs::write(cycle_path(&dir, "2026-04-01_2027-03-31"), b).unwrap();
        fs::write(dir.join("cycles").join("broken.json"), "not json").unwrap();

        let days = load_year_days(&dir, 2026).unwrap();
        assert_eq!(days.len(), 2);
        assert!(days.contains_key("2026-02-10"));
        assert!(days.contains_key("2026-05-05"));
        assert!(!days.contains_key("2025-12-30"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn save_image_verifies_magic_bytes() {
        let dir = std::env::temp_dir().join(format!("just-trace-img-{}", Uuid::new_v4()));
        let png = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x01];
        let rel = save_image_bytes(&dir, "2026-12-24", "image/png", &png).unwrap();
        assert!(rel.starts_with("2026-12-24/") && rel.ends_with(".png"));
        let data_url = read_image_as_data_url(&dir, &rel).unwrap();
        assert!(data_url.starts_with("data:image/png;base64,"));

        let bad = b"not an image";
        assert!(save_image_bytes(&dir, "2026-12-24", "image/png", bad).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn launch_lock_date_boundaries_and_config_compat() {
        assert!(is_launch_locked_date("2026-12-24"));
        assert!(is_launch_locked_date("2026-12-25"));
        assert!(!is_launch_locked_date("2026-12-26"));
        assert!(!is_launch_locked_date("2027-01-01"));

        assert!(ensure_launch_unlocked("2026-12-25", Some("en")).is_err());
        assert!(ensure_launch_unlocked("2026-12-25", Some("id"))
            .unwrap_err()
            .contains("2026-12-26"));
        assert!(ensure_launch_unlocked("2026-12-26", Some("en")).is_ok());
        assert!(ensure_launch_unlocked("2027-01-01", Some("id")).is_ok());

        // Existing config.json without birthdayUnlockSeen must deserialize cleanly as false.
        let legacy = r#"{"schemaVersion":1,"onboarded":true,"handle":"efter","cycleStartMonth":12,"cycleStartDay":26}"#;
        let parsed: UserConfig = serde_json::from_str(legacy).unwrap();
        assert!(!parsed.birthday_unlock_seen);
        assert_eq!(parsed.handle, "efter");
    }
}
