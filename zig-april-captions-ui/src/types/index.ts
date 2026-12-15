export interface Caption {
  id: string;
  text: string;
  captionType: 'partial' | 'final';
  timestamp: number;
}

// Structured meeting context for better AI assistance
export interface MeetingContext {
  userRole: string;
  userName: string;
  meetingType: string;
  meetingSize: number;
  additionalContext: string;
}

// AI Settings for Gemini integration
export interface AISettings {
  api_key: string;
  model: GeminiModel;
  translation_language?: TranslationLanguage;
  meeting_context?: string; // Legacy: User's meeting purpose/agenda (for backward compatibility)
  structured_meeting_context?: MeetingContext; // New: Structured meeting context
  use_external_knowledge?: boolean; // Allow AI to use general knowledge beyond context (default: false)
}

export const GEMINI_MODEL = 'gemini-3.8-flash';

export type GeminiModel = typeof GEMINI_MODEL;

export type AppLanguage = 'en' | 'vi';

export type TranslationLanguage =
  | 'none'
  | 'zh-CN'
  | 'ja'
  | 'es'
  | 'fr'
  | 'de'
  | 'ko'
  | 'tr'
  | 'ar'
  | 'ru'
  | 'pt'
  | 'vi';

export const TRANSLATION_LANGUAGES: Record<TranslationLanguage, string> = {
  'none': 'None',
  'zh-CN': 'Chinese (Simplified)',
  'ja': 'Japanese',
  'es': 'Spanish',
  'fr': 'French',
  'de': 'German',
  'ko': 'Korean',
  'tr': 'Turkish',
  'ar': 'Arabic',
  'ru': 'Russian',
  'pt': 'Portuguese',
  'vi': 'Vietnamese',
};

export interface Settings {
  model_path: string;
  audio_source: 'mic' | 'monitor';
  font_size: number;
  theme: 'light' | 'dark' | 'system';
  language: AppLanguage;
  ai?: AISettings;
  window_opacity?: number; // background alpha 0.1-1, Linux only (needs the transparent window)
  text_color?: string; // hex colour for all app text; unset = theme colours
}

// Summary state
export interface SummaryState {
  content: string | null;
  isLoading: boolean;
  error: string | null;
  lastGeneratedAt: number | null;
}

// Questions state
export interface QuestionsState {
  questions: string[];
  isLoading: boolean;
  error: string | null;
  lastGeneratedAt: number | null;
}

// Knowledge base entry
export interface KnowledgeEntry {
  id: string;
  content: string;
  created_at: number;
  nominated: boolean; // Whether this entry is selected for use with Gemini
}

// Note view for Knowledge Panel UI
export interface NoteView {
  id: string;
  title: string;        // First line of content (up to 50 chars)
  preview: string;      // First 100 chars of content
  content: string;      // Full content
  nominated: boolean;
  created_at: number;
}

// Note editor state
export interface NoteEditorState {
  mode: 'edit' | 'preview';
  content: string;
  isDirty: boolean;
  isSaving: boolean;
}

// Idea entry for grammar correction and script generation
export interface IdeaEntry {
  id: string;
  title: string;
  raw_content: string;        // User's raw input with mistakes
  corrected_script: string;   // Gemini corrected script
  created_at: number;         // Unix timestamp in milliseconds
}

// Timeline items for unified Ideas tab display
export type TimelineItemType = 'summary' | 'questions' | 'idea' | 'greeting';

export interface BaseTimelineItem {
  id: string;
  timestamp: number;
  type: TimelineItemType;
}

export interface SummaryTimelineItem extends BaseTimelineItem {
  type: 'summary';
  content: string;
}

export interface QuestionsTimelineItem extends BaseTimelineItem {
  type: 'questions';
  questions: string[];
  source: 'generated' | 'ask';
  lineContext?: string;
}

export interface IdeaTimelineItem extends BaseTimelineItem {
  type: 'idea';
  title: string;
  rawContent: string;
  correctedScript: string;
}

export interface GreetingTimelineItem extends BaseTimelineItem {
  type: 'greeting';
  title?: string;
  content: string;
}

export type TimelineItem = SummaryTimelineItem | QuestionsTimelineItem | IdeaTimelineItem | GreetingTimelineItem;

export interface CaptionEvent {
  type: 'ready' | 'listening' | 'caption' | 'warning' | 'error' | 'stopped';
  captionType?: 'partial' | 'final';
  text?: string;
  timestamp?: number;
  message?: string;
  version?: string;
  source?: string;
}

// Gemini API response types
export interface GeminiResponse {
  candidates: Array<{
    content?: {
      parts: Array<{ text?: string; thought?: boolean }>;
    };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
}

// Chat history entry - unified record of all interactions
export type ChatHistoryEntryType = 'transcript' | 'question' | 'answer' | 'summary' | 'idea' | 'translation' | 'greeting';

export interface ChatHistoryEntry {
  id: string;
  timestamp: number;
  entry_type: ChatHistoryEntryType;
  content: string;
  metadata?: Record<string, unknown>; // For type-specific data
}

// Context compression snapshot
export interface ContextSnapshot {
  id: string;
  created_at: number;
  summary: string;           // Compressed summary of old context
  covered_until: number;     // Timestamp of last message in summary
  original_token_count: number;  // Estimated tokens before compression
  compressed_token_count: number; // Estimated tokens after compression
}

// Chat history stats from backend
export interface ChatHistoryStats {
  total_entries: number;
  total_chars: number;
  estimated_tokens: number;
  by_type: {
    transcript?: number;
    question?: number;
    answer?: number;
    summary?: number;
    idea?: number;
  };
}

// Compressed context for API calls
export interface CompressedContext {
  sessionSummary: string;      // From latest snapshot
  knowledgeBase: string;       // User's nominated knowledge
  recentHistory: string;       // Recent chat entries (full)
  meetingContext: string;      // User's meeting context (role, type, etc.)
  estimatedTokens: number;
}

// ============================================================================
// NEW: Chat Feature Types
// ============================================================================

// Chat message roles
export type ChatMessageRole = 'user' | 'assistant' | 'system';

// Chat message for the new Chat tab
export interface ChatMessage {
  id: string;
  role: ChatMessageRole;
  content: string;
  timestamp: number;
  command?: ChatCommandType; // For command messages: /ask, /answer, etc.
  metadata?: Record<string, unknown>;
  isStreaming?: boolean; // For AI responses that are still streaming
}

// Chat commands for action buttons
export type ChatCommandType = '/info' | '/ask' | '/answer' | '/talk' | '/translate' | '/greeting' | '/summary' | '/full-summary' | '/questions' | '/talk-suggestions' | '/ask-about-line' | '/catch-up';

// Chat session
export interface ChatSession {
  id: string;
  title: string;
  created_at: number;
  updated_at: number;
  message_count: number;
}

// Vector search options
export interface VectorSearchOptions {
  limit?: number;
  entryTypes?: ChatHistoryEntryType[];
  sessionId?: string;
  minSimilarity?: number;
}

// Vector search result
export interface VectorSearchResult {
  entry: ChatHistoryEntry;
  similarity: number;
}

// SSE streaming events
export interface ChatChunkEvent {
  sessionId: string;
  messageId: string;
  text: string;
  isComplete: boolean;
}

export interface ChatErrorEvent {
  sessionId: string;
  messageId: string;
  error: string;
}

export interface ChatCompleteEvent {
  sessionId: string;
  messageId: string;
}
