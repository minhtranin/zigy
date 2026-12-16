import type { ReactNode } from 'react';
import { MoreVertical, Play, Sparkles, Square } from 'lucide-react';
import { Translations } from '../translations';

interface Props {
  isRunning: boolean;
  isLoading: boolean;
  status: string;
  error: string | null;
  onStart: () => void;
  onStop: () => void;
  onClear: () => void;
  modelPath: string;
  onGenerateSummary: () => void;
  onGenerateQuestions: () => void;
  isSummaryLoading: boolean;
  isQuestionsLoading: boolean;
  hasApiKey: boolean;
  hasTranscript: boolean;
  t: Translations;
  // Meeting init and greeting
  onInitMeeting: () => void;
  onGenerateGreeting: () => void;
  isGreetingLoading: boolean;
  hasMeetingContext: boolean;
  // Send commands to chat
  onAddCommandToChat?: (command: string, text?: string) => void;
  // 'compact' = Start/Stop icon plus a hover menu for the narrow layout, 'all' = boxed with the error message
  section?: 'all' | 'compact';
  extraMenuItems?: ReactNode;
}

export function ControlBar({
  isRunning,
  isLoading,
  error,
  onStart,
  onStop,
  onClear,
  modelPath,
  onGenerateSummary: _onGenerateSummary,
  onGenerateQuestions: _onGenerateQuestions,
  isSummaryLoading: _isSummaryLoading,
  isQuestionsLoading: _isQuestionsLoading,
  hasApiKey,
  hasTranscript,
  t,
  onInitMeeting,
  onGenerateGreeting: _onGenerateGreeting,
  isGreetingLoading: _isGreetingLoading,
  hasMeetingContext,
  onAddCommandToChat,
  section = 'all',
  extraMenuItems,
}: Props) {
  const canStart = !isRunning && !isLoading && modelPath;
  const canGenerateAI = hasApiKey && hasTranscript;
  const canGenerateGreeting = hasApiKey;

  // Send commands to chat instead of timeline
  const handleGreeting = () => {
    if (onAddCommandToChat) {
      onAddCommandToChat('/greeting', '');
    }
  };

  const handleSummary = () => {
    if (onAddCommandToChat) {
      onAddCommandToChat('/summary', '');
    }
  };

  const handleFullSummary = () => {
    if (onAddCommandToChat) {
      onAddCommandToChat('/full-summary', '');
    }
  };

  const primaryButtons = (
    <>
      {/* Primary Controls - Start/Stop first */}
      {!isRunning ? (
        <button
          className="px-2.5 py-1 text-xs text-white bg-green-500 dark:bg-green-600 rounded-full hover:bg-green-600 dark:hover:bg-green-500 disabled:bg-gray-300 dark:disabled:bg-gray-800 disabled:cursor-not-allowed transition-colors"
          onClick={onStart}
          disabled={!canStart}
        >
          {isLoading ? `${t.start}...` : t.start}
        </button>
      ) : (
        <button
          className="px-2.5 py-1 text-xs text-white bg-red-500 dark:bg-red-600 rounded-full hover:bg-red-600 dark:hover:bg-red-500 transition-colors"
          onClick={onStop}
        >
          {t.stop}
        </button>
      )}

      <button
        className="px-2.5 py-1 text-xs bg-slate-200 dark:bg-[#21262D] text-slate-900 dark:text-white rounded-full hover:bg-slate-300 dark:hover:bg-[#30363D] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        onClick={onClear}
        disabled={isLoading}
      >
        {t.clear}
      </button>
    </>
  );

  const aiButtons = (
    <>
      {/* AI Features - consistent slate color for all buttons except Start/Stop */}
      <button
        className="w-full px-3 py-1 text-xs text-left whitespace-nowrap hover:bg-gray-100 dark:hover:bg-[#21262D] disabled:opacity-40 disabled:cursor-not-allowed"
        onClick={onInitMeeting}
        title={hasMeetingContext ? 'Meeting context set - click to update' : 'Set meeting context'}
      >
        {hasMeetingContext ? '✓ Init' : 'Init'}
      </button>

      <button
        className="w-full px-3 py-1 text-xs text-left whitespace-nowrap hover:bg-gray-100 dark:hover:bg-[#21262D] disabled:opacity-40 disabled:cursor-not-allowed"
        onClick={handleGreeting}
        disabled={!canGenerateGreeting}
        title="Generate ice-breaker questions in chat"
      >
        {t.iceBreakers}
      </button>

      <button
        className="w-full px-3 py-1 text-xs text-left whitespace-nowrap hover:bg-gray-100 dark:hover:bg-[#21262D] disabled:opacity-40 disabled:cursor-not-allowed"
        onClick={handleSummary}
        disabled={!canGenerateAI}
        title={t.summaryBtnTooltip}
      >
        {t.generateSummaryBtn}
      </button>

      <button
        className="w-full px-3 py-1 text-xs text-left whitespace-nowrap hover:bg-gray-100 dark:hover:bg-[#21262D] disabled:opacity-40 disabled:cursor-not-allowed"
        onClick={handleFullSummary}
        disabled={!canGenerateAI}
        title={t.fullSummaryBtnTooltip}
      >
        {t.fullSummaryBtn}
      </button>
    </>
  );

  const aiMenu = (openUp: boolean) => (
    <div className="relative group/ai flex">
      <button className="flex items-center gap-1 px-2.5 py-1 text-xs bg-slate-200 dark:bg-[#21262D] text-slate-900 dark:text-white rounded-full hover:bg-slate-300 dark:hover:bg-[#30363D] transition-colors">
        <Sparkles size={12} />
        {t.aiTools}
      </button>
      <div className={`absolute left-0 z-30 hidden group-hover/ai:block group-focus-within/ai:block ${openUp ? 'bottom-full pb-1' : 'top-full pt-1'}`}>
        <div className="flex flex-col py-1 rounded-md border border-gray-200 dark:border-[#30363D] bg-white dark:bg-[#161B22] shadow-lg">
          {aiButtons}
        </div>
      </div>
    </div>
  );

  if (section === 'compact') {
    const menuItem = 'w-full px-3 py-1 text-xs text-left whitespace-nowrap hover:bg-gray-100 dark:hover:bg-[#21262D] disabled:opacity-40 disabled:cursor-not-allowed';
    return (
      <div className="flex flex-col gap-1 items-center">
        {!isRunning ? (
          <button
            className="p-1.5 text-white bg-green-500 dark:bg-green-600 rounded-full hover:bg-green-600 dark:hover:bg-green-500 disabled:bg-gray-300 dark:disabled:bg-gray-800 disabled:cursor-not-allowed transition-colors"
            onClick={onStart}
            disabled={!canStart}
            title={isLoading ? `${t.start}...` : t.start}
            aria-label={t.start}
          >
            <Play size={12} />
          </button>
        ) : (
          <button
            className="p-1.5 text-white bg-red-500 dark:bg-red-600 rounded-full hover:bg-red-600 dark:hover:bg-red-500 transition-colors"
            onClick={onStop}
            title={t.stop}
            aria-label={t.stop}
          >
            <Square size={12} />
          </button>
        )}
        <div className="relative group/cap flex">
          <button
            className="p-1.5 rounded-full text-slate-900 dark:text-white hover:bg-slate-200 dark:hover:bg-[#21262D] transition-colors"
            aria-label={t.aiTools}
          >
            <MoreVertical size={14} />
          </button>
          <div className="absolute right-0 top-full pt-1 z-30 hidden group-hover/cap:block group-focus-within/cap:block">
            <div className="flex flex-col py-1 rounded-md border border-gray-200 dark:border-[#30363D] bg-white dark:bg-[#161B22] shadow-lg">
              {extraMenuItems}
              <button className={menuItem} onClick={onClear} disabled={isLoading}>
                {t.clear}
              </button>
              <div className="my-1 h-px bg-gray-200 dark:bg-[#30363D]" />
              {aiButtons}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5 p-2 bg-white dark:bg-[#0D1117] rounded-lg border border-gray-200 dark:border-[#30363D]">
      <div className="flex gap-1.5 items-center">
        {primaryButtons}
        <div className="h-4 w-px bg-slate-300 dark:bg-[#30363D]"></div>
        {aiMenu(true)}
      </div>

      {error && (
        <div className="p-2 text-xs text-red-700 bg-red-100 dark:bg-red-900/20 dark:text-red-400 border border-red-200 dark:border-red-900/30 rounded-md">
          {error}
        </div>
      )}
    </div>
  );
}
