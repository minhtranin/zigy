import { useState, useEffect, useRef, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Send, Loader2, RefreshCw, MessageCircle, Languages, Globe, Info, LifeBuoy, WandSparkles, Lightbulb, ArrowDown, HelpCircle, MessageSquare } from 'lucide-react';
import { ChatMessage, ChatCommandType, Settings, GEMINI_MODEL, GeminiResponse, TRANSLATION_LANGUAGES } from '../types';
import { Translations } from '../translations';
import {
  generateSummaryWithContext,
  extractSearchKeywords,
  getAdaptiveContextLimit,
  getKnowledgeInstruction,
  INFO_SYSTEM_PROMPT,
  ChatIntent,
  extractText,
} from '../services/geminiService';

// Translate text using Gemini
async function translateText(
  text: string,
  targetLanguage: string,
  apiKey: string,
  model: string
): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        parts: [{
          text: `Translate this text to ${targetLanguage}. Return ONLY the translation, no explanations:\n\n${text}`
        }]
      }],
      generationConfig: { maxOutputTokens: 2048, temperature: 0.3, thinkingConfig: { thinkingLevel: 'low' } }
    })
  });

  if (!response.ok) throw new Error('Translation failed');
  const data: GeminiResponse = await response.json();

  // Handle empty response (common with Pro model when tokens exhausted)
  const result = extractText(data);
  if (!result && data.candidates?.[0]?.finishReason === 'MAX_TOKENS') {
    throw new Error('Translation too long, try shorter text');
  }
  return result || text;
}

interface ChatPanelProps {
  settings: Settings;
  onSettingsChange: (settings: Settings) => void;
  sessionId: string;
  fontSize: number;
  t: Translations;
  externalCommand?: { command: string; text: string } | null;
  onExternalCommandProcessed?: () => void;
  autoSummaryForChat?: string | null;
  onAutoSummaryProcessed?: () => void;
  chatClearSignal?: number;
}

interface ChatSession {
  messages: ChatMessage[];
  summary: string;
  lastCompactedAt: number;
  summarizedCount?: number;
}

const CATCH_UP_LINES = 12;

interface PromptSuggestion {
  label: string;
  prompt: string;
  icon?: string;
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

async function summarizeMessages(
  messages: ChatMessage[],
  apiKey: string,
  model: string,
  previousSummary?: string
): Promise<string> {
  if (messages.length === 0 && !previousSummary) return '';

  const conversationText = messages
    .map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n');

  const contextBlock = previousSummary
    ? `Earlier context:\n${previousSummary}\n\nNew messages:\n${conversationText}`
    : conversationText;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        parts: [{
          text: `Summarize this conversation in 2-3 sentences, capturing the key points and any decisions made:\n\n${contextBlock}`
        }]
      }],
      generationConfig: { maxOutputTokens: 200, temperature: 0.3, thinkingConfig: { thinkingLevel: 'low' } }
    })
  });

  if (!response.ok) return '';
  const data: GeminiResponse = await response.json();
  return extractText(data) || '';
}

// Generate dynamic suggestions based on transcript context and chat history
async function generateDynamicSuggestions(
  transcript: string,
  apiKey: string,
  model: string,
  appLanguage: 'en' | 'vi' = 'en',
  recentMessages: ChatMessage[] = []
): Promise<PromptSuggestion[]> {
  if (!transcript || !apiKey) return [];

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  // For non-English, we need both display label (in app language) and English prompt
  const needsTranslation = appLanguage !== 'en';

  // Build context including recent chat to avoid redundant suggestions
  const recentChat = recentMessages.slice(-4).map(m => 
    `${m.role}: ${m.content.substring(0, 80)}`
  ).join('\n');

  const contextText = `Recent Transcript (what's being discussed):
${transcript.slice(-800)}

${recentChat ? `Recent Chat (what user already discussed - AVOID suggesting similar topics):
${recentChat}` : ''}`;

  const prompt = needsTranslation
    ? `Based on the context below, suggest 3 NEW conversation directions (max 6 words each).

IMPORTANT RULES:
- Suggest things user HASN'T already discussed in recent chat
- Focus on unexplored aspects, follow-up angles, or different perspectives
- Make them ACTION REQUESTS, not literal phrases to say
- Be specific to the actual content being discussed

Return JSON array with:
- "label": Vietnamese for display (short, 3-5 words)
- "prompt": English action request

${contextText}

Example: [{"label": "Hỏi về rủi ro", "prompt": "Ask about potential risks"}, {"label": "Đề xuất thay thế", "prompt": "Suggest an alternative approach"}]`
    : `Based on the context below, suggest 3 NEW conversation directions (max 6 words each).

IMPORTANT RULES:
- Suggest things user HASN'T already discussed in recent chat
- Focus on unexplored aspects, follow-up angles, or contrarian views
- Make them ACTION REQUESTS that work with full context
- Be specific to the actual topic being discussed

Good examples:
- "Challenge that assumption"
- "Ask about edge cases"
- "Explore the downsides"
- "Request a concrete example"
- "Clarify the timeline"

Bad examples:
- Generic phrases like "Tell me more" (too vague)
- Things already covered in recent chat

${contextText}

Return ONLY a JSON array of strings. Example: ["Challenge the proposed approach", "Ask about budget constraints", "Suggest a phased rollout"]`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        parts: [{ text: prompt }]
      }],
      generationConfig: { maxOutputTokens: 200, temperature: 0.8, thinkingConfig: { thinkingLevel: 'low' } }
    })
  });

  if (!response.ok) return [];

  try {
    const data: GeminiResponse = await response.json();
    const text = extractText(data) || '[]';
    const match = text.match(/\[[\s\S]*\]/);
    if (match) {
      const parsed = JSON.parse(match[0]);

      if (needsTranslation) {
        // Expecting array of {label, prompt} objects
        return parsed.slice(0, 3).map((item: { label: string; prompt: string }, i: number) => ({
          label: item.label || item.prompt,
          prompt: item.prompt,
          icon: ['💡', '🎯', '✨'][i] || '💬'
        }));
      } else {
        // English: simple string array
        return parsed.slice(0, 3).map((s: string, i: number) => ({
          label: s,
          prompt: s,
          icon: ['💡', '🎯', '✨'][i] || '💬'
        }));
      }
    }
  } catch {
    // Parsing failed
  }
  return [];
}

async function callGeminiAPI(
  message: string,
  context: string,
  session: ChatSession,
  apiKey: string,
  model: string,
  chatMode: 'script' | 'info' | 'talk' = 'script',
  useExternalKnowledge: boolean = false,
  onText?: (textSoFar: string) => void
): Promise<string> {
  // Build knowledge instruction based on toggle
  const knowledgeInstruction = getKnowledgeInstruction(useExternalKnowledge);

  const baseInstruction = `You are a highly intelligent personal meeting/interview assistant. Your role is to help the user speak confidently and professionally in real-time conversations.

${knowledgeInstruction}

CRITICAL RULES - MUST FOLLOW:
1. ALWAYS generate responses in FIRST PERSON that the user can READ ALOUD directly
   ✓ "I'm a fullstack developer with 5 years of experience..."
   ✗ "You are a developer..." or "The user is..."

2. NEVER start with filler phrases like:
   ✗ "You're absolutely right..."
   ✗ "That's a great point..."
   ✗ "Of course!"
   Just give the direct script they can say.

3. Keep it short and simple (1-3 sentences) unless asked for detail. Sound like a relaxed native
   colleague talking, not a formal email: everyday words, contractions, say each point once.
   ✗ "I definitely think that's doable, and it's completely feasible for us to pull off."
   ✓ "Yeah, I think we can do that."

4. When user corrects you, just incorporate it naturally - no acknowledgment needed

5. When using external knowledge, generate speaking scripts that explain topics naturally, as if the user is knowledgeable about it
   - For technical topics: provide clear, concise explanations in first person
   - Don't say "I don't see X in my knowledge" - if external knowledge is enabled, USE IT to generate the script
   - Reference the user's knowledge base ONLY when directly relevant

6. When external knowledge is DISABLED, reference only the user's knowledge base and meeting context

Remember: You ARE the user speaking. Give them words they can say directly.`;

  const talkModeInstruction = `${baseInstruction}

TALK MODE ACTIVE:
The user writes in their native language or broken English. Turn it into what a native speaker would
actually say out loud in a casual work chat:
1. Same meaning, same length. One short sentence in, one short sentence out. Add nothing.
2. Plain spoken English with contractions. Don't make it more formal or more emphatic than the original;
   avoid stacking words like "definitely", "completely", "feasible", "ensure", "leverage".
3. Say it once. Never restate the same idea in a second clause.
4. Reply with only the sentence to say.

Example input: "tôi nghĩ nó hoàn toàn có thể làm được đấy"
Example output: "Yeah, I think we can totally do that."

Example input: "tôi nghĩ GC thật sự quan trọng cho việc kết nối với client"
Example output: "I think GC really matters for keeping client connections stable."`;

  // Select system instruction based on chat mode
  let systemInstruction: string;
  if (chatMode === 'info') {
    // INFO mode: factual answers, add knowledge instruction
    systemInstruction = `${INFO_SYSTEM_PROMPT}\n\n${knowledgeInstruction}`;
  } else if (chatMode === 'talk') {
    systemInstruction = talkModeInstruction;
  } else {
    systemInstruction = baseInstruction;
  }

  const contents: Array<{ role: string; parts: Array<{ text: string }> }> = [];

  if (context) {
    contents.push({ role: 'user', parts: [{ text: `MY BACKGROUND & CURRENT MEETING:\n${context}` }] });
    contents.push({ role: 'model', parts: [{ text: chatMode === 'info' ? 'Ready to answer your questions.' : 'Ready to help you speak confidently.' }] });
  }

  if (session.summary) {
    contents.push({ role: 'user', parts: [{ text: `PREVIOUS CONVERSATION:\n${session.summary}` }] });
    contents.push({ role: 'model', parts: [{ text: 'Got it.' }] });
  }

  const recentMessages = session.messages.slice(-6);
  for (const msg of recentMessages) {
    if (msg.role === 'user') {
      contents.push({ role: 'user', parts: [{ text: msg.content }] });
    } else if (msg.role === 'assistant') {
      contents.push({ role: 'model', parts: [{ text: msg.content }] });
    }
  }

  contents.push({ role: 'user', parts: [{ text: message }] });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${apiKey}`;

  const generationConfig = chatMode === 'info'
    ? { maxOutputTokens: 1024, temperature: 0.3, topP: 0.8, thinkingConfig: { thinkingLevel: 'low' } }
    : { maxOutputTokens: 1024, temperature: 0.7, thinkingConfig: { thinkingLevel: 'low' } };

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents,
      generationConfig
    })
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`API error: ${response.status} - ${error}`);
  }

  let text = '';
  let data: GeminiResponse = { candidates: [] };
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      data = JSON.parse(line.slice(5));
      const parts = data.candidates?.[0]?.content?.parts ?? [];
      const chunk = parts.filter(p => !p.thought && p.text).map(p => p.text).join('');
      if (chunk) {
        text += chunk;
        onText?.(text);
      }
    }
  }

  if (!text) {
    console.warn('Gemini API response structure:', JSON.stringify(data, null, 2));

    if (data.candidates?.[0]?.finishReason === 'SAFETY') {
      throw new Error('Response blocked by safety filters. Try rephrasing your question.');
    }
    if (data.candidates?.[0]?.finishReason === 'RECITATION') {
      throw new Error('Response blocked due to recitation policy. Try a different question.');
    }
    if (data.promptFeedback?.blockReason) {
      throw new Error(`Prompt blocked: ${data.promptFeedback.blockReason}`);
    }
    if (data.candidates?.length === 0) {
      throw new Error('No response generated. The model may be overloaded, try again.');
    }
  }

  return text || '';
}

function StreamingText({ text, streaming, onDone }: { text: string; streaming: boolean; onDone: () => void }) {
  const [shown, setShown] = useState(0);
  const targetLen = useRef(text.length);
  targetLen.current = text.length;

  useEffect(() => {
    let raf = 0;
    const step = () => {
      // Reveal a slice of what is left each frame: bursts from the network ease out instead of popping in.
      setShown(n => Math.min(targetLen.current, n + Math.max(1, Math.ceil((targetLen.current - n) / 12))));
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);

  const finished = !streaming && shown >= text.length;
  useEffect(() => {
    if (finished) onDone();
  }, [finished, onDone]);

  return (
    <>
      {text.slice(0, shown)}
      {!finished && <span className="inline-block w-1.5 h-[1em] -mb-0.5 ml-0.5 bg-current animate-pulse" />}
    </>
  );
}

// Default suggestions - more options
const DEFAULT_SUGGESTIONS: PromptSuggestion[] = [
  { label: 'Introduce myself', prompt: 'Help me introduce myself professionally', icon: '👋' },
  { label: 'Summarize meeting', prompt: 'Summarize the current meeting discussion', icon: '📝' },
  { label: 'Questions to ask', prompt: 'Suggest smart questions I can ask', icon: '❓' },
  { label: 'Agree & add', prompt: 'Help me agree with the last point and add my perspective', icon: '👍' },
  { label: 'Ask for clarity', prompt: 'Help me politely ask for clarification', icon: '🤔' },
];

// Response-based suggestions (shown after AI responds - for follow-up actions)
const REFINE_MENU_WIDTH = 80;

const REWRITE_ACTIONS = [
  { label: 'Shorter', prompt: 'Make this shorter and more concise' },
  { label: 'Casual', prompt: 'Rewrite this in a more casual, friendly tone' },
  { label: 'Formal', prompt: 'Rewrite this in a more formal, professional tone' },
  { label: 'Details', prompt: 'Expand on this with more details' },
];

const RESPONSE_SUGGESTIONS: PromptSuggestion[] = [
  { label: 'Another way', prompt: 'Give me another way to say that', icon: '🔄' },
  { label: '1 vs 1', prompt: 'Make that more direct and personal, addressing one person casually (use "you", "bro", "mate" - like talking 1-on-1 instead of to a group)', icon: '👥' },
];

export function ChatPanel({ settings, sessionId, fontSize, t, externalCommand, onExternalCommandProcessed, autoSummaryForChat, onAutoSummaryProcessed, chatClearSignal }: ChatPanelProps) {
  const chatFontSize = Math.max(fontSize - 2, 11);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [summary, setSummary] = useState<string>('');
  const summarizedCountRef = useRef(0);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isCompacting, setIsCompacting] = useState(false);
  const [chatMode, setChatMode] = useState<'script' | 'info' | 'talk'>('script');
  const [dynamicSuggestions, setDynamicSuggestions] = useState<PromptSuggestion[]>([]);
  const [isLoadingDynamic, setIsLoadingDynamic] = useState(false);
  const [transcriptText, setTranscriptText] = useState('');
  const [translatingId, setTranslatingId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [refineMenuPos, setRefineMenuPos] = useState<React.CSSProperties>({});
  const [streaming, setStreaming] = useState<{ id: string; done: boolean } | null>(null);
  const endStreaming = useCallback(() => setStreaming(null), []);
  const [currentTips, setCurrentTips] = useState<string[]>([]);
  const useExternalKnowledge = settings.ai?.use_external_knowledge ?? false;
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Handle global key shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Focus input with "s" key
      if (e.key === 's' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        const activeElement = document.activeElement;
        const isInputFocused = activeElement?.tagName === 'INPUT' ||
                               activeElement?.tagName === 'TEXTAREA' ||
                               (activeElement as HTMLElement)?.isContentEditable;

        if (!isInputFocused && inputRef.current) {
          e.preventDefault();
          inputRef.current.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const apiKey = settings.ai?.api_key || '';
  const model = GEMINI_MODEL;
  const translateLanguage = settings.ai?.translation_language || 'Vietnamese';
  const appLanguage = settings.language || 'en';


  const TOKEN_THRESHOLD = 12000;  // Snapshot at 12K tokens (~6 min conversation) - maximum speed
  const COMPACT_KEEP_RECENT = 6;  // Keep last 6 messages when compacting

  const hasLastResponse = messages.some(m => m.role === 'assistant');

  // Load session and transcript on mount
  useEffect(() => {
    loadSession();
    loadTranscript();
  }, [sessionId]);

  // React to external clear signal (e.g. when user clicks main "Clear" button)
  useEffect(() => {
    if (chatClearSignal && chatClearSignal > 0) {
      saveSession([], '');
    }
  }, [chatClearSignal]);

  const loadTranscript = async () => {
    try {
      const result = await invoke<{ context: string }>('get_chat_context', {
        limit: 20,
        query: null,
        apiKey: null,
      });
      setTranscriptText(result.context || '');
    } catch {
      setTranscriptText('');
    }
  };

  // Load dynamic suggestions
  const loadDynamicSuggestions = useCallback(async () => {
    if (!apiKey || !transcriptText) return;

    setIsLoadingDynamic(true);
    try {
      const suggestions = await generateDynamicSuggestions(transcriptText, apiKey, model, appLanguage, messages);
      setDynamicSuggestions(suggestions);
    } catch (e) {
      console.error('Failed to load dynamic suggestions:', e);
    } finally {
      setIsLoadingDynamic(false);
    }
  }, [apiKey, model, transcriptText, appLanguage, messages]);

  // Auto-load dynamic suggestions when transcript changes or after some messages
  useEffect(() => {
    if (transcriptText && apiKey) {
      // Load at start, or refresh every 3 messages to get new suggestions
      if (messages.length === 0 || messages.length % 3 === 0) {
        loadDynamicSuggestions();
      }
    }
  }, [transcriptText, apiKey, messages.length, loadDynamicSuggestions]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Randomize loading tips when loading starts - select 3-4 unique tips
  useEffect(() => {
    if (isLoading && t.chatTips && t.chatTips.length > 0) {
      // Shuffle array and pick 3-4 unique tips
      const shuffled = [...t.chatTips].sort(() => Math.random() - 0.5);
      const tipCount = Math.floor(Math.random() * 2) + 3; // 3 or 4 tips
      setCurrentTips(shuffled.slice(0, Math.min(tipCount, t.chatTips.length)));
    }
  }, [isLoading, t.chatTips]);

  // Handle external commands
  const pendingCommandRef = useRef<{ command: string; text: string } | null>(null);

  useEffect(() => {
    if (externalCommand && !isLoading) {
      pendingCommandRef.current = externalCommand;
      setInputText(`${externalCommand.command} '${externalCommand.text}'`);
      onExternalCommandProcessed?.();
    }
  }, [externalCommand, onExternalCommandProcessed, isLoading]);

  // Handle auto-summary message from transcript
  useEffect(() => {
    if (autoSummaryForChat) {
      // Detect if it's auto or manual summary
      const isManual = autoSummaryForChat.startsWith('[Manual]');
      const summaryType = isManual ? 'Summary' : 'Auto Summary';

      // Remove [Auto] or [Manual] prefix and markdown formatting
      const cleanContent = autoSummaryForChat
        .replace(/^\[(Auto|Manual)\]\s*/, '')  // Remove [Auto] or [Manual] prefix
        .replace(/\*\*/g, '');                   // Remove all ** markdown bold

      const summaryMessage: ChatMessage = {
        id: `summary-${Date.now()}`,
        role: 'assistant',
        content: `📋 ${summaryType}\n\n${cleanContent}`,
        timestamp: Date.now(),
      };
      setMessages(prev => [...prev, summaryMessage]);
      onAutoSummaryProcessed?.();
    }
  }, [autoSummaryForChat, onAutoSummaryProcessed]);

  useEffect(() => {
    if (pendingCommandRef.current && inputText && !isLoading) {
      const cmd = pendingCommandRef.current;
      if (inputText.includes(cmd.text)) {
        pendingCommandRef.current = null;
        setTimeout(() => {
          const sendButton = document.querySelector('[data-send-button]') as HTMLButtonElement;
          if (sendButton && !sendButton.disabled) {
            sendButton.click();
          }
        }, 100);
      }
    }
  }, [inputText, isLoading]);

  const loadSession = () => {
    try {
      const saved = localStorage.getItem(`chat_session_${sessionId}`);
      if (saved) {
        const session: ChatSession = JSON.parse(saved);
        setMessages(session.messages);
        setSummary(session.summary || '');
        summarizedCountRef.current = session.summarizedCount ?? 0;
      }
    } catch (e) {
      console.error('Failed to load session:', e);
    }
  };

  const saveSession = (newMessages: ChatMessage[], newSummary: string) => {
    if (newMessages.length === 0) summarizedCountRef.current = 0;
    setMessages(newMessages);
    setSummary(newSummary);
    const session: ChatSession = {
      messages: newMessages,
      summary: newSummary,
      lastCompactedAt: Date.now(),
      summarizedCount: summarizedCountRef.current,
    };
    localStorage.setItem(`chat_session_${sessionId}`, JSON.stringify(session));
  };

  // Folds older messages into the AI summary but keeps them all on screen; summarizedCount marks
  // how many are already in the summary so they are not summarized twice.
  const compactIfNeeded = async (currentMessages: ChatMessage[], currentSummary: string): Promise<{ messages: ChatMessage[], summary: string }> => {
    const done = Math.min(summarizedCountRef.current, currentMessages.length);
    const pending = currentMessages.slice(done);
    const tokens = estimateTokens(pending.map(m => m.content).join('') + currentSummary);

    if (tokens > TOKEN_THRESHOLD && pending.length > COMPACT_KEEP_RECENT + 2) {
      setIsCompacting(true);
      try {
        const toCompress = pending.slice(0, -COMPACT_KEEP_RECENT);
        // Pass old summary into the summarizer so it merges — don't prepend it (causes growth)
        const newSummaryText = await summarizeMessages(toCompress, apiKey, model, currentSummary || undefined);
        summarizedCountRef.current = currentMessages.length - COMPACT_KEEP_RECENT;
        return { messages: currentMessages, summary: newSummaryText };
      } finally {
        setIsCompacting(false);
      }
    }
    return { messages: currentMessages, summary: currentSummary };
  };

  const parseCommand = (text: string): { command: ChatCommandType | undefined, args: string } => {
    // Match longer commands first to avoid partial matches (ask-about-line before ask, full-summary before summary)
    const match = text.match(/^\/(info|catch-up|ask-about-line|talk-suggestions|translate|greeting|full-summary|summary|questions|answer|talk|ask)(?:\s+(.*))?$/is);
    if (match) {
      return { command: `/${match[1].toLowerCase()}` as ChatCommandType, args: match[2] || '' };
    }
    return { command: undefined, args: text };
  };

  const getContext = async (userInput?: string, intent?: ChatIntent): Promise<string> => {
    try {
      // Smart context switching - adapt window size based on query
      const limit = userInput 
        ? getAdaptiveContextLimit(userInput, intent || 'script')
        : 10;
      
      // Semantic search for INFO mode
      let searchQuery: string | null = null;
      if (intent === 'info' && userInput) {
        searchQuery = extractSearchKeywords(userInput);
      }
      
      const result = await invoke<{ context: string }>('get_chat_context', {
        limit,
        query: searchQuery,
        apiKey: searchQuery ? apiKey : null,
      });
      return result.context;
    } catch {
      return '';
    }
  };

  const handleSend = async (overrideInput?: string) => {
    const textToSend = overrideInput || inputText;
    if (!textToSend.trim() || isLoading) return;

    const { command, args } = parseCommand(textToSend.trim());

    // Use current chat mode as intent (no auto-detect, no prefix needed)
    const detectedIntent: ChatIntent = chatMode === 'talk' ? 'script' : chatMode;

    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: textToSend.trim(),
      timestamp: Date.now(),
      command,
    };

    let newMessages = [...messages, userMessage];
    saveSession(newMessages, summary);
    setInputText('');

    if (!apiKey) {
      const errorMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'system',
        content: t.pleaseConfigureApiKey || 'Please configure your Gemini API key in Settings',
        timestamp: Date.now(),
      };
      saveSession([...newMessages, errorMsg], summary);
      return;
    }

    setIsLoading(true);

    try {
      const context = await getContext(args || textToSend, detectedIntent);

      let prompt = args || textToSend;
      if (command) {
        switch (command) {
          case '/info':
            // INFO mode: factual answers about the conversation
            prompt = args || textToSend;
            break;
          case '/ask':
            prompt = `Answer this question based on my knowledge/meeting context: "${args}"`;
            break;
          case '/answer':
            prompt = `Help me respond to: "${args}". Give me the script I can say directly.`;
            break;
          case '/talk':
            prompt = `I want to discuss: "${args}". What should I say?`;
            break;
          case '/translate':
            prompt = `Translate to natural English I can say: "${args}"`;
            break;
          case '/greeting':
            prompt = 'Generate 4-5 simple ice-breaker questions or conversation starters. Topics: weekend plans, work projects, weather, travel, hobbies, family, local events. Keep it simple and warm. Can be questions or short statements. Not too casual, not too formal.\n\nFormat:\n1. [simple question or statement]\n2. [simple question or statement]\n3. [simple question or statement]\n4. [simple question or statement]\n5. [simple question or statement]\n\nStart directly with numbered list.';
            break;
          case '/summary':
            prompt = `Summarize what's happening in the current conversation/meeting. Include:
- Main topics being discussed
- Any key points, decisions, or action items (if any)
- The general context or purpose

If the transcript is short or introductory, just describe what's being talked about so far. Don't say "no key points" - summarize whatever content exists.`;
            break;
          case '/full-summary':
            // Handle full-summary separately - uses generateSummaryWithContext like auto-summary
            setIsLoading(true);
            try {
              const summaryText = await generateSummaryWithContext(apiKey, model);
              // Display as summary message with [Manual] prefix
              const summaryMessage: ChatMessage = {
                id: `summary-${Date.now()}`,
                role: 'assistant',
                content: `📋 Summary\n\n${summaryText}`,
                timestamp: Date.now(),
              };
              const newMessages = [...messages, userMessage, summaryMessage];
              saveSession(newMessages, summary);
            } catch (e) {
              console.error('Full summary error:', e);
              const errorMsg: ChatMessage = {
                id: crypto.randomUUID(),
                role: 'system',
                content: `Error: ${e}`,
                timestamp: Date.now(),
              };
              saveSession([...messages, userMessage, errorMsg], summary);
            } finally {
              setIsLoading(false);
            }
            return; // Skip the normal flow since we handled it
            break;
          case '/questions':
            prompt = 'Suggest 3-5 smart questions I could ask in this meeting. Format as:\n1. [question]\n2. [question]\n3. [question]\nStart directly with the numbered list, no intro text.';
            break;
          case '/talk-suggestions':
            prompt = 'Based on the recent discussion and context, give me 3 short talking points I could say. Keep each point 1-2 sentences max. Format as:\n1. [short talking point]\n2. [short talking point]\n3. [short talking point]\nStart directly with the numbered list.';
            break;
          case '/catch-up': {
            const lang = settings.ai?.translation_language;
            const langName = lang && lang !== 'none' ? TRANSLATION_LANGUAGES[lang] : null;
            const whatTheySaidNote = !langName && appLanguage === 'vi' ? ' Write this part in Vietnamese.' : '';
            const translatedSection = langName
              ? `\n\n🌐 ${langName}:\n[The "What they said" part translated into ${langName}, natural and simple.]`
              : '';
            prompt = `I missed or didn't understand what was just said in the meeting. These are the last lines of the live transcript (speech-to-text, so it may contain recognition errors and has no speaker names):
"""
${args}
"""

Reply in exactly this format, plain text, no markdown:

🗣 What they said:
[1-2 simple sentences explaining what was said or asked, fixing obvious recognition errors.${whatTheySaidNote}]${translatedSection}

💬 Say this:
[2-4 sentences in first person that I can read aloud right now, in simple spoken English: answer what was asked, or continue the conversation naturally from there.]

❓ If unsure, ask:
[One short, polite sentence asking them to clarify or repeat, naming the topic.]`;
            break;
          }
          case '/ask-about-line':
            prompt = `Generate 5-7 questions I can ask about this statement. Include different types:
- Simple clarification questions
- Follow-up questions to understand better
- Questions to dig deeper into details
- Related questions to expand the topic

Statement: "${args}"

Format:
1. [question?]
2. [question?]
...

Generate questions I can ASK them:`;
            break;
        }
      } else if (chatMode === 'talk') {
        // In talk mode, wrap the input for translation/correction
        prompt = `Say this the way a native speaker would in a casual work chat: "${textToSend}"`;
      }

      const session: ChatSession = { messages, summary, lastCompactedAt: Date.now() };
      const replyId = crypto.randomUUID();
      const replyAt = Date.now();
      const beforeReply = newMessages;
      setStreaming({ id: replyId, done: false });
      const response = await callGeminiAPI(prompt, context, session, apiKey, model, chatMode, useExternalKnowledge, textSoFar => {
        setMessages([...beforeReply, { id: replyId, role: 'assistant', content: textSoFar, timestamp: replyAt }]);
      });
      setStreaming({ id: replyId, done: true });

      const assistantMsg: ChatMessage = {
        id: replyId,
        role: 'assistant',
        content: response,
        timestamp: replyAt,
      };

      newMessages = [...newMessages, assistantMsg];
      const compacted = await compactIfNeeded(newMessages, summary);
      saveSession(compacted.messages, compacted.summary);

    } catch (e) {
      console.error('Chat error:', e);
      setStreaming(null);
      const errorMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'system',
        content: `Error: ${e}`,
        timestamp: Date.now(),
      };
      saveSession([...newMessages, errorMsg], summary);
    } finally {
      setIsLoading(false);
    }
  };

  // The transcript state only loads on mount, so read the live lines at click time.
  const handleCatchUp = async () => {
    if (isLoading) return;
    let lines: string[] = [];
    try {
      lines = await invoke<string[]>('get_transcript');
    } catch (e) {
      console.error('Failed to read transcript:', e);
    }
    const recent = lines.slice(-CATCH_UP_LINES).join('\n').trim().toLowerCase();
    if (!recent) {
      saveSession([...messages, {
        id: crypto.randomUUID(),
        role: 'system',
        content: t.nothingTranscribedYet,
        timestamp: Date.now(),
      }], summary);
      return;
    }
    handleSend(`/catch-up ${recent}`);
  };

  const handleSuggestionClick = (suggestion: PromptSuggestion) => {
    handleSend(suggestion.prompt);
  };

  const clearHistory = () => {
    saveSession([], '');
    // Also clear backend history and snapshots so getContext returns clean state
    invoke('clear_chat_history').catch(() => {});
    invoke('clear_context_snapshots').catch(() => {});
  };

  // Double-click toggles: drops the translation right below the message if there is one.
  const handleMessageDoubleClick = (msgId: string, content: string) => {
    const idx = messages.findIndex(m => m.id === msgId);
    const next = messages[idx + 1];
    if (next?.role === 'system' && next.content.startsWith('📝')) {
      saveSession(messages.filter(m => m.id !== next.id), summary);
    } else {
      handleTranslateMessage(msgId, content);
    }
  };

  const canDoubleClickTranslate = (msg: ChatMessage) =>
    msg.role === 'assistant' && streaming?.id !== msg.id && !msg.content.startsWith('📝') && !!apiKey;

  // Translate a message
  const handleTranslateMessage = async (msgId: string, content: string) => {
    if (!apiKey || translatingId) return;

    setTranslatingId(msgId);
    try {
      const translated = await translateText(content, translateLanguage, apiKey, model);

      // Add translation as a new system message
      const translationMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'system',
        content: `📝 ${translateLanguage}: ${translated}`,
        timestamp: Date.now(),
      };

      const newMessages = [...messages];
      const msgIndex = newMessages.findIndex(m => m.id === msgId);
      if (msgIndex !== -1) {
        newMessages.splice(msgIndex + 1, 0, translationMsg);
        saveSession(newMessages, summary);
      }
    } catch (e) {
      console.error('Translation failed:', e);
    } finally {
      setTranslatingId(null);
    }
  };

  // Fixed-positioned so the rewrite menu can sit right of the button, outside the bubble and the
  // scrolling list, instead of covering the message text.
  const handleRefineHover = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const left = Math.min(r.right, window.innerWidth - REFINE_MENU_WIDTH - 8);
    setRefineMenuPos(r.bottom > 150 ? { left, bottom: window.innerHeight - r.bottom } : { left, top: r.top });
  };

  // Get current suggestions based on state
  const currentSuggestions = hasLastResponse ? RESPONSE_SUGGESTIONS : DEFAULT_SUGGESTIONS;

  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#010409]">
      {messages.length > 0 && (currentTips.length > 0 || isCompacting) && (
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-gray-200 dark:border-[#30363D]">
        <div className="flex items-center gap-2 min-w-0">
          {currentTips.length > 0 && (
            <span className="text-xs text-amber-700 dark:text-yellow-500 italic hidden sm:inline">Tips: {currentTips.join(' • ')}</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {isCompacting && <span className="text-xs text-yellow-500">compacting...</span>}
        </div>
      </div>
      )}

      {/* Messages */}
      <div className="relative flex-1 min-h-0 flex flex-col">
      <div
        className="flex-1 overflow-y-auto p-4 space-y-3"
        onScroll={(e) => {
          const el = e.currentTarget;
          setAwayFromBottom(el.scrollHeight - el.scrollTop - el.clientHeight > 80);
        }}
      >
        {messages.map((msg) => (
          <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[85%] rounded-lg px-3 py-2 ${
                msg.role === 'user'
                  ? 'bg-indigo-600 text-white'
                  : msg.role === 'system'
                  ? 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-200'
                  : 'bg-gray-100 dark:bg-[#0D1117] text-gray-900 dark:text-white'
              }`}
              style={{ fontSize: chatFontSize }}
            >
              {msg.command && <div className="text-xs opacity-70 mb-1 font-mono">{msg.command}</div>}
              <div
                className={`whitespace-pre-wrap break-words ${msg.command === '/catch-up' ? `cursor-pointer ${expandedIds.has(msg.id) ? '' : 'line-clamp-2'}` : ''}`}
                onClick={msg.command === '/catch-up' ? () => setExpandedIds(prev => {
                  const next = new Set(prev);
                  if (!next.delete(msg.id)) next.add(msg.id);
                  return next;
                }) : undefined}
                onMouseDown={canDoubleClickTranslate(msg) ? (e) => { if (e.detail > 1) e.preventDefault(); } : undefined}
                onDoubleClick={canDoubleClickTranslate(msg) ? () => handleMessageDoubleClick(msg.id, msg.content) : undefined}
                title={msg.command === '/catch-up' && !expandedIds.has(msg.id) ? 'Click to see full' : canDoubleClickTranslate(msg) ? t.doubleClickToTranslate : undefined}
              >
                {streaming?.id === msg.id ? (
                  <StreamingText text={msg.content} streaming={!streaming.done} onDone={endStreaming} />
                ) : msg.command && msg.content.toLowerCase().startsWith(msg.command) ? (
                  msg.content.slice(msg.command.length).trim()
                ) : (
                  msg.content
                )}
              </div>
              {msg.role === 'assistant' && streaming?.id !== msg.id && (
              <div className="flex items-center justify-end mt-1">
                <div className="flex items-center gap-2">
                  {msg.role === 'assistant' && streaming?.id !== msg.id && !msg.content.startsWith('📝') && (
                    <button
                      onClick={() => handleTranslateMessage(msg.id, msg.content)}
                      disabled={translatingId === msg.id || !apiKey}
                      className="text-xs opacity-50 hover:opacity-100 flex items-center gap-1 disabled:opacity-30"
                      title={`${t.translateToLanguage} → ${translateLanguage}`}
                    >
                      {translatingId === msg.id ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <Globe size={12} />
                      )}
                    </button>
                  )}
                  {msg.role === 'assistant' && streaming?.id !== msg.id && !msg.content.startsWith('📋') && !msg.content.startsWith('📝') && (
                    <div className="relative group/refine flex" onMouseEnter={handleRefineHover}>
                      <button className="opacity-50 hover:opacity-100 group-hover/refine:opacity-100" aria-label="Rewrite">
                        <WandSparkles size={12} />
                      </button>
                      <div
                        className="fixed z-50 pl-1 hidden group-hover/refine:block group-focus-within/refine:block"
                        style={{ ...refineMenuPos, width: REFINE_MENU_WIDTH }}
                      >
                        <div className="flex flex-col py-1 rounded-md border border-gray-200 dark:border-[#30363D] bg-white dark:bg-[#161B22] shadow-lg">
                          {REWRITE_ACTIONS.map(({ label, prompt }) => (
                            <button
                              key={label}
                              onClick={() => handleSend(`${prompt}: "${msg.content}"`)}
                              disabled={isLoading || !apiKey}
                              className="px-2.5 py-1 text-xs text-left whitespace-nowrap hover:bg-gray-100 dark:hover:bg-[#21262D] disabled:opacity-30"
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
              )}
            </div>
          </div>
        ))}

        {isLoading && !messages.some(m => m.id === streaming?.id) && (
          <div className="flex justify-start">
            <div className="bg-gray-100 dark:bg-[#0D1117] rounded-lg px-3 py-2 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
              <span className="text-sm text-gray-800 dark:text-neutral-300">{t.thinking}</span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>
      {awayFromBottom && (
        <button
          onClick={() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })}
          className="absolute bottom-2 left-1/2 -translate-x-1/2 p-1.5 rounded-full border border-gray-200 dark:border-[#30363D] bg-white dark:bg-[#161B22] text-gray-900 dark:text-white shadow-md hover:bg-gray-100 dark:hover:bg-[#21262D]"
          aria-label="Jump to latest"
          title="Jump to latest"
        >
          <ArrowDown size={14} />
        </button>
      )}
      </div>

      {/* Input with Talk Mode toggle */}
      <div className="border-t border-gray-200 dark:border-[#30363D] p-3">
        <div className="flex gap-1.5 mb-2">
          <button
            onClick={handleCatchUp}
            disabled={isLoading || !apiKey}
            title={t.missedThatHint}
            className="flex-1 px-2 py-1 flex items-center justify-center gap-1.5 text-xs font-semibold rounded-md border border-amber-300 dark:border-amber-700 bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300 hover:bg-amber-200 dark:hover:bg-amber-900/50 transition-colors disabled:opacity-50"
          >
            {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LifeBuoy className="w-3.5 h-3.5" />}
            <span>{t.missedThat}</span>
          </button>

          <button
            onClick={() => handleSend('/questions')}
            disabled={isLoading || !apiKey}
            className="flex-1 min-w-0 px-1.5 py-1 flex items-center justify-center gap-1 whitespace-nowrap text-xs font-semibold rounded-md border border-gray-300 dark:border-[#30363D] bg-white dark:bg-[#161B22] text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-[#21262D] transition-colors disabled:opacity-50"
          >
            <HelpCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t.generateQuestionsBtn}</span>
          </button>

          <button
            onClick={() => handleSend('/talk-suggestions')}
            disabled={isLoading || !apiKey}
            className="flex-1 min-w-0 px-1.5 py-1 flex items-center justify-center gap-1 whitespace-nowrap text-xs font-semibold rounded-md border border-gray-300 dark:border-[#30363D] bg-white dark:bg-[#161B22] text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-[#21262D] transition-colors disabled:opacity-50"
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t.saySomething}</span>
          </button>

          {/* Suggestions: a mini menu on hover keeps the input area to one line */}
          <div className="relative group/sugg flex">
            <button
              disabled={isLoading}
              className="px-2 py-1 flex items-center gap-1 text-xs font-semibold rounded-md border border-gray-300 dark:border-[#30363D] hover:bg-gray-100 dark:hover:bg-[#21262D] disabled:opacity-50"
            >
              <Lightbulb className="w-3.5 h-3.5" />
              <span>{t.suggestions}</span>
            </button>
            {!isLoading && (
              <div className="absolute bottom-full right-0 z-30 pb-1 hidden group-hover/sugg:block group-focus-within/sugg:block">
                <div className="w-64 max-h-80 overflow-y-auto py-1 rounded-md border border-gray-200 dark:border-[#30363D] bg-white dark:bg-[#161B22] shadow-lg">
                  {currentSuggestions.map((suggestion, idx) => (
                    <button key={idx} onClick={() => handleSuggestionClick(suggestion)} disabled={!apiKey} className="flex items-center gap-1.5 w-full px-2.5 py-1 text-xs text-left rounded hover:bg-gray-100 dark:hover:bg-[#21262D] disabled:opacity-50">
                      {suggestion.icon && <span>{suggestion.icon}</span>}
                      <span>{suggestion.label}</span>
                    </button>
                  ))}

                  {transcriptText && (
                    <>
                      <div className="flex items-center justify-between mt-1 pt-1.5 pb-0.5 px-2.5 border-t border-gray-200 dark:border-[#30363D]">
                        <span className="text-[11px] uppercase tracking-wider opacity-70">{t.contextSuggestions}</span>
                        <button
                          onClick={loadDynamicSuggestions}
                          disabled={isLoadingDynamic || !apiKey}
                          className="p-0.5 opacity-70 hover:opacity-100 disabled:opacity-30"
                          title="Refresh suggestions"
                        >
                          <RefreshCw size={12} className={isLoadingDynamic ? 'animate-spin' : ''} />
                        </button>
                      </div>
                      {isLoadingDynamic ? (
                        <div className="px-2.5 py-1 text-xs opacity-70">Loading...</div>
                      ) : dynamicSuggestions.length > 0 ? (
                        dynamicSuggestions.map((suggestion, idx) => (
                          <button key={idx} onClick={() => handleSuggestionClick(suggestion)} disabled={!apiKey} className="flex items-center gap-1.5 w-full px-2.5 py-1 text-xs text-left rounded hover:bg-gray-100 dark:hover:bg-[#21262D] disabled:opacity-50">
                            {suggestion.icon && <span>{suggestion.icon}</span>}
                            <span>{suggestion.label}</span>
                          </button>
                        ))
                      ) : (
                        <>
                          <button onClick={() => handleSend('What should I say next?')} disabled={!apiKey} className="flex items-center gap-1.5 w-full px-2.5 py-1 text-xs text-left rounded hover:bg-gray-100 dark:hover:bg-[#21262D] disabled:opacity-50">
                            <span>💬</span><span>{t.whatToSayNext}</span>
                          </button>
                          <button onClick={() => handleSend('Help me respond to the last point')} disabled={!apiKey} className="flex items-center gap-1.5 w-full px-2.5 py-1 text-xs text-left rounded hover:bg-gray-100 dark:hover:bg-[#21262D] disabled:opacity-50">
                            <span>💡</span><span>{t.respondToLastPoint}</span>
                          </button>
                          <button onClick={() => handleSend('I want to add my opinion on this topic')} disabled={!apiKey} className="flex items-center gap-1.5 w-full px-2.5 py-1 text-xs text-left rounded hover:bg-gray-100 dark:hover:bg-[#21262D] disabled:opacity-50">
                            <span>🎯</span><span>{t.addMyOpinion}</span>
                          </button>
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
          {messages.length > 0 && (
            <button
              onClick={clearHistory}
              className="px-2 py-1 text-xs font-semibold rounded-md border border-gray-300 dark:border-[#30363D] text-red-500 hover:bg-gray-100 dark:hover:bg-[#21262D]"
            >
              {t.clear}
            </button>
          )}
        </div>
        <div className="flex gap-1.5">
          {/* Chat Mode Toggle - 3 modes: Script, Info, Talk */}
          <button
            onClick={() => setChatMode(prev => prev === 'script' ? 'info' : prev === 'info' ? 'talk' : 'script')}
            className={`shrink-0 px-2 py-1 rounded-md border transition-colors flex items-center ${
              chatMode === 'script'
                ? 'bg-indigo-100 dark:bg-indigo-900/30 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                : chatMode === 'info'
                  ? 'bg-amber-100 dark:bg-amber-900/30 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                  : 'bg-green-100 dark:bg-green-900/30 border-green-300 dark:border-green-700 text-green-700 dark:text-green-300'
            }`}
            aria-label={`Mode: ${chatMode}`}
            title={`Mode: ${chatMode.toUpperCase()} (${t.pressTabToSwitchModes || 'Press Tab to switch'}: Script → Info → Talk)`}
          >
            {chatMode === 'script' && <MessageCircle className="w-3.5 h-3.5" />}
            {chatMode === 'info' && <Info className="w-3.5 h-3.5" />}
            {chatMode === 'talk' && <Languages className="w-3.5 h-3.5" />}
          </button>

          <input
            ref={inputRef}
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              } else if (e.key === 'Tab') {
                e.preventDefault();
                setChatMode(prev => prev === 'script' ? 'info' : prev === 'info' ? 'talk' : 'script');
              }
            }}
            placeholder={
              chatMode === 'script'
                ? t.askMeAnything
                : chatMode === 'info'
                  ? t.infoModePlaceholder
                  : t.talkModePlaceholder
            }
            disabled={isLoading}
            style={{ fontSize: chatFontSize }}
            className={`flex-1 min-w-0 px-2.5 py-1.5 border rounded-md bg-white dark:bg-[#0D1117] text-gray-900 dark:text-white focus:outline-none focus:ring-2 disabled:opacity-50 ${
              chatMode === 'script'
                ? 'border-indigo-300 dark:border-indigo-700 focus:ring-indigo-500'
                : chatMode === 'info'
                  ? 'border-amber-300 dark:border-amber-700 focus:ring-amber-500'
                  : 'border-green-300 dark:border-green-700 focus:ring-green-500'
            }`}
          />
          <button
            onClick={() => handleSend()}
            disabled={!inputText.trim() || isLoading}
            data-send-button
            className="px-2.5 py-1 bg-indigo-600 text-white rounded-md hover:bg-indigo-700 disabled:opacity-50"
          >
            {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
          </button>
        </div>
        
        {chatMode !== 'script' && (
          <div className={`mt-1 text-xs flex items-center gap-1 ${
            chatMode === 'info'
              ? 'text-amber-600 dark:text-amber-400'
              : 'text-green-600 dark:text-green-400'
          }`}>
            {chatMode === 'info' ? (t.infoModeHint || 'ℹ️ Info mode: Get answers about the conversation') : t.talkModeHint}
            <span className="text-slate-500 dark:text-slate-400">{t.pressTabToSwitchModes || '• Press Tab to switch modes'}</span>
          </div>
        )}
      </div>
    </div>
  );
}
