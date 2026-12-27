use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub const SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum AiProvider {
    #[default]
    Gemini,
    Groq,
    Openrouter,
    Ollama,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Mood {
    Focused,
    Flow,
    Chill,
    Tired,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AuditLabel {
    Low,
    Medium,
    Optimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConfig {
    pub provider: AiProvider,
    pub api_key: String,
    pub model: String,
}

impl Default for AiConfig {
    fn default() -> Self {
        Self {
            provider: AiProvider::Gemini,
            api_key: String::new(),
            model: "gemini-3.5-flash-lite".to_string(),
        }
    }
}

fn default_schema_version() -> u32 {
    SCHEMA_VERSION
}

fn default_start_unit() -> u8 {
    1
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateOption {
    pub key: String,
    pub label: String,
    pub score: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateQuestion {
    pub id: String,
    pub prompt: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<TemplateOption>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub optional: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateAnswerPair {
    pub question: String,
    pub answer: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub score: Option<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserConfig {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    #[serde(default)]
    pub onboarded: bool,
    #[serde(default)]
    pub handle: String,
    #[serde(default = "default_start_unit", alias = "birthMonth")]
    pub cycle_start_month: u8,
    #[serde(default = "default_start_unit", alias = "birthDay")]
    pub cycle_start_day: u8,
    #[serde(default)]
    pub ai: AiConfig,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    #[serde(default)]
    pub birthday_unlock_seen: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub template_questions: Vec<TemplateQuestion>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub goals: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recovery: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub distraction: Option<String>,
}

impl Default for UserConfig {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            onboarded: false,
            handle: String::new(),
            cycle_start_month: 1,
            cycle_start_day: 1,
            ai: AiConfig::default(),
            language: None,
            birthday_unlock_seen: false,
            template_questions: Vec::new(),
            goals: Vec::new(),
            recovery: None,
            distraction: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentRef {
    pub id: String,
    pub relative_path: String,
    pub mime_type: String,
    pub width: u32,
    pub height: u32,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TraceEntry {
    pub id: String,
    pub content: String,
    pub created_at: String,
    pub updated_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mood: Option<Mood>,
    pub tags: Vec<String>,
    pub highlighted: bool,
    pub attachments: Vec<AttachmentRef>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CheckInAnswers {
    #[serde(default)]
    pub accomplished: String,
    #[serde(default)]
    pub sleep: String,
    #[serde(default)]
    pub nutrition: String,
    #[serde(default)]
    pub highlight_or_blocker: String,
    #[serde(default)]
    pub overall_vibe: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub responses: Vec<TemplateAnswerPair>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyAudit {
    pub level: u8,
    pub label: AuditLabel,
    pub summary: String,
    pub tags: Vec<String>,
    pub mood: Mood,
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider: Option<AiProvider>,
    pub created_at: String,
    pub answers: CheckInAnswers,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub id: String,
    pub role: String,
    pub content: String,
    pub timestamp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DayRecord {
    pub date: String,
    #[serde(default)]
    pub traces: Vec<TraceEntry>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manual_level: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audit: Option<DailyAudit>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub chat_messages: Vec<ChatMessage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnnualRecapCache {
    pub cycle_id: String,
    pub generated_at: String,
    pub growth_comparison: String,
    pub persona_title: String,
    pub closing_note: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CycleData {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    pub cycle_id: String,
    pub start_date: String,
    pub end_date: String,
    #[serde(default, alias = "yearLabel")]
    pub cycle_year: u16,
    #[serde(default)]
    pub days: HashMap<String, DayRecord>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recap: Option<AnnualRecapCache>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapPayload {
    pub today: String,
    pub config: UserConfig,
    pub cycle: CycleData,
    pub data_dir: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddTraceInput {
    pub date: String,
    pub content: String,
    pub mood: Option<Mood>,
    pub tags: Vec<String>,
    pub highlighted: bool,
    pub attachments: Vec<AttachmentRef>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTraceInput {
    pub date: String,
    pub trace_id: String,
    pub content: String,
    pub mood: Option<Mood>,
    pub tags: Vec<String>,
    pub highlighted: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveImageInput {
    pub date: String,
    pub data_base64: String,
    pub mime_type: String,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunDailyAuditInput {
    pub date: String,
    pub answers: CheckInAnswers,
    pub manual_level: Option<u8>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyAuditOutcome {
    pub day: DayRecord,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecapOutcome {
    pub recap: AnnualRecapCache,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavePngOutcome {
    pub saved_path: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendChatMessageInput {
    pub date: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SendChatOutcome {
    pub day: DayRecord,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reply: Option<ChatMessage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
}
