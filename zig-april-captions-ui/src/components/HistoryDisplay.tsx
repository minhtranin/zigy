import { useEffect, useRef, useState } from 'react';
import {
  HelpCircle,
  MessageSquare,
  Mic,
  Languages,
  Loader2,
  MoreVertical,
  ArrowDown,
} from 'lucide-react';
import type { GeminiModel, TranslationLanguage } from '../types';
import { GEMINI_MODEL, TRANSLATION_LANGUAGES } from '../types';
import { Translations } from '../translations';

interface Props {
  text: string;
  fontSize: number;
  apiKey?: string;
  model?: GeminiModel;
  onIdeaAdded?: () => void;
  onQuestionsGenerated?: (questions: string[], lineContext?: string) => void;
  translationLanguage?: TranslationLanguage;
  t: Translations;
  onAddCommandToChat?: (command: string, text: string) => void;
  onFinalizeLiveText?: () => void;
  offlineTranslations?: Map<string, string>;
  translationStatus?: 'disconnected' | 'connecting' | 'connected' | 'error';
}

const LINE_MENU_HEIGHT = 120;
const lineMenuItem = 'flex items-center gap-2 px-3 py-1 text-left whitespace-nowrap text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-[#21262D] disabled:opacity-40 disabled:cursor-not-allowed';

// Translate text using Gemini
async function translateLine(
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
  const data = await response.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || text;
}

export function HistoryDisplay({
  text,
  fontSize,
  apiKey,
  model = GEMINI_MODEL,
  onIdeaAdded: _onIdeaAdded,
  onQuestionsGenerated: _onQuestionsGenerated,
  translationLanguage = 'vi',
  t,
  onAddCommandToChat,
  onFinalizeLiveText,
  offlineTranslations,
  translationStatus,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [translations, setTranslations] = useState<Record<number, string>>({});
  const [translatingIndex, setTranslatingIndex] = useState<number | null>(null);
  const [lineMenuPos, setLineMenuPos] = useState<{ right: number; top?: number; bottom?: number }>({ right: 0 });

  const lines = text ? text.toLowerCase().split('\n').filter(line => line.trim() !== '') : [];

  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const scrollToBottom = () => {
    if (containerRef.current) containerRef.current.scrollTop = containerRef.current.scrollHeight;
  };

  // Follow new lines unless the user scrolled up to read older ones.
  useEffect(() => {
    if (!awayFromBottom) scrollToBottom();
  }, [text]);

  const handleAnswerClick = (index: number) => {
    onFinalizeLiveText?.(); // Finalize live text first (no-hang)
    const lineText = lines[index];
    onAddCommandToChat?.('/answer', lineText);
  };

  const handleAskClick = (index: number) => {
    onFinalizeLiveText?.(); // Finalize live text first (no-hang)
    const lineText = lines[index];

    // Get surrounding context (previous and next lines if they exist)
    const surroundingLines: string[] = [];
    if (index > 0) surroundingLines.push(lines[index - 1]);
    surroundingLines.push(lineText);
    if (index < lines.length - 1) surroundingLines.push(lines[index + 1]);

    // Create context string with priority
    const context = surroundingLines.join(' | ');
    onAddCommandToChat?.('/ask-about-line', context);
  };

  const handleTalkClick = (index: number) => {
    onFinalizeLiveText?.(); // Finalize live text first (no-hang)
    const lineText = lines[index];
    onAddCommandToChat?.('/talk', lineText);
  };

  // Fixed-positioned so the line menu escapes the scrolling list; flips up near the bottom.
  const [contextMenu, setContextMenu] = useState<{ index: number; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', close);
    containerRef.current?.addEventListener('scroll', close);
    const container = containerRef.current;
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', close);
      container?.removeEventListener('scroll', close);
    };
  }, [contextMenu]);

  const handleLineContextMenu = (e: React.MouseEvent, index: number) => {
    if (!onAddCommandToChat) return;
    e.preventDefault();
    const x = Math.min(e.clientX, window.innerWidth - 150);
    const y = Math.min(e.clientY, window.innerHeight - LINE_MENU_HEIGHT);
    setContextMenu({ index, x, y });
  };

  const renderLineMenu = (i: number, onPick?: () => void) => {
    const pick = (fn: () => void) => () => { fn(); onPick?.(); };
    return (
      <div className="flex flex-col py-1 text-xs rounded-md border border-gray-200 dark:border-[#30363D] bg-white dark:bg-[#161B22] shadow-lg">
        <button className={lineMenuItem} onClick={pick(() => handleAskClick(i))} disabled={!apiKey}>
          <HelpCircle size={13} />{t.clarify}
        </button>
        <button className={lineMenuItem} onClick={pick(() => handleAnswerClick(i))} disabled={!apiKey}>
          <MessageSquare size={13} />{t.answer}
        </button>
        <button className={lineMenuItem} onClick={pick(() => handleTalkClick(i))} disabled={!apiKey}>
          <Mic size={13} />{t.talk}
        </button>
        <button className={lineMenuItem} onClick={pick(() => handleTranslateClick(i))} disabled={!apiKey || translatingIndex === i}>
          <Languages size={13} />{translatingIndex === i ? t.translating : (translations[i] ? t.hide : t.translate)}
        </button>
      </div>
    );
  };

  const handleLineMenuHover = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const right = window.innerWidth - r.right;
    setLineMenuPos(r.top + LINE_MENU_HEIGHT > window.innerHeight
      ? { right, bottom: window.innerHeight - r.bottom }
      : { right, top: r.top });
  };

  const handleTranslateClick = async (index: number) => {
    if (!apiKey || translatingIndex !== null) return;
    
    onFinalizeLiveText?.(); // Finalize live text first (no-hang)

    // If already translated, toggle off
    if (translations[index]) {
      setTranslations(prev => {
        const next = { ...prev };
        delete next[index];
        return next;
      });
      return;
    }

    const lineText = lines[index];
    setTranslatingIndex(index);

    try {
      const languageName = TRANSLATION_LANGUAGES[translationLanguage] || 'Vietnamese';
      const translated = await translateLine(lineText, languageName, apiKey, model);
      setTranslations(prev => ({ ...prev, [index]: translated }));
    } catch (e) {
      console.error('Translation failed:', e);
    } finally {
      setTranslatingIndex(null);
    }
  };

  return (
    <div className="bg-white dark:bg-[#0D1117] rounded-lg shadow-md p-3 flex flex-col h-full border border-gray-200 dark:border-[#30363D]">
      {offlineTranslations && offlineTranslations.size > 0 && (
        <div className="flex-shrink-0 pb-1 mb-1 border-b border-gray-200 dark:border-[#30363D] flex items-center justify-end">
          <span className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider">
            {translationStatus === 'connected' ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <span className="text-emerald-600 dark:text-emerald-400">VI</span>
              </>
            ) : (
              <>
                <Loader2 size={10} className="animate-spin text-amber-500" />
                <span className="text-amber-600 dark:text-amber-400">VI</span>
              </>
            )}
          </span>
        </div>
      )}
      <div className="relative flex-1 min-h-0 flex flex-col">
      <div
        className="flex-1 overflow-y-auto min-h-0"
        ref={containerRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          setAwayFromBottom(el.scrollHeight - el.scrollTop - el.clientHeight > 40);
        }}
      >
        {lines.length > 0 ? (
          <div className="text-gray-900 dark:text-white" style={{ fontSize: `${fontSize}px` }}>
            {lines.map((line, i) => {
              return (
                <div key={i} onContextMenu={(e) => handleLineContextMenu(e, i)} className="flex items-start gap-1 py-2 border-b border-gray-200 dark:border-[#30363D] last:border-b-0">
                  <div className="flex-1 min-w-0 flex flex-col gap-2">
                    <div
                      className={`leading-relaxed ${apiKey ? 'cursor-pointer' : ''}`}
                      style={{ wordWrap: 'break-word', overflowWrap: 'anywhere' }}
                      onMouseDown={(e) => { if (e.detail > 1) e.preventDefault(); }}
                      onDoubleClick={() => handleTranslateClick(i)}
                      title={apiKey ? t.doubleClickToTranslate : undefined}
                    >
                      {line}
                    </div>
                    {/* Auto-translation from Gemini Live WebSocket */}
                    {offlineTranslations?.get(line.trim().toLowerCase()) && (
                      <div className="text-[0.85em] text-emerald-600 dark:text-emerald-400 pl-2 border-l-2 border-emerald-300 dark:border-emerald-600 leading-snug">
                        {offlineTranslations.get(line.trim().toLowerCase())}
                      </div>
                    )}
                    {/* Manual per-click translation */}
                    {translations[i] && (
                      <div className="text-[0.9em] text-blue-600 dark:text-blue-400 italic pl-2 border-l-2 border-blue-300 dark:border-blue-500">
                        {translations[i]}
                      </div>
                    )}
                  </div>
                  {onAddCommandToChat && (
                    <div className="relative group/line shrink-0" onMouseEnter={handleLineMenuHover}>
                      <button
                        className="p-1 rounded-full text-gray-500 dark:text-neutral-400 hover:bg-gray-100 dark:hover:bg-[#21262D] hover:text-gray-900 dark:hover:text-white"
                        aria-label={t.aiTools}
                      >
                        {translatingIndex === i ? <Loader2 size={14} className="animate-spin" /> : <MoreVertical size={14} />}
                      </button>
                      <div className="fixed z-30 pr-7 hidden group-hover/line:block group-focus-within/line:block" style={lineMenuPos}>
                        {renderLineMenu(i)}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
      {contextMenu && (
        <div
          className="fixed z-50"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {renderLineMenu(contextMenu.index, () => setContextMenu(null))}
        </div>
      )}
      {awayFromBottom && (
        <button
          onClick={scrollToBottom}
          className="absolute bottom-1 left-1/2 -translate-x-1/2 p-1.5 rounded-full border border-gray-200 dark:border-[#30363D] bg-white dark:bg-[#161B22] text-gray-900 dark:text-white shadow-md hover:bg-gray-100 dark:hover:bg-[#21262D]"
          aria-label="Jump to latest"
          title="Jump to latest"
        >
          <ArrowDown size={14} />
        </button>
      )}
      </div>
    </div>
  );
}
