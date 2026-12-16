import { useEffect, useState, type ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useCaptions } from './hooks/useCaptions';
import { TranscriptionDisplay } from './components/TranscriptionDisplay';
import { HistoryDisplay } from './components/HistoryDisplay';
import { AIPanel } from './components/AIPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { AboutPanel } from './components/AboutPanel';
import { KnowledgePanel } from './components/KnowledgePanel';
import { ControlBar } from './components/ControlBar';
import { TitleBar } from './components/TitleBar';
import { InitMeetingModal } from './components/InitMeetingModal';
import type { Settings, MeetingContext } from './types';
import { GEMINI_MODEL } from './types';
import { getTranslations } from './translations';
import { generateMeetingGreeting } from './services/geminiService';
import { ResizeHandles } from './components/ResizeHandles';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { isLinux } from './platform';
import { applySeeThroughStyles } from './seeThrough';
import { useMediaQuery } from './hooks/useMediaQuery';
import { ChevronDown, ChevronUp } from 'lucide-react';

// Narrow (sidebar) layout is the default; at this width the captions and chat sit side by side.
const WIDE_LAYOUT = '(min-width: 900px)';
import './App.css'; // Keep for global styles like scrollbar

function App() {
  const [activeTab, setActiveTab] = useState('captions');
  const isWide = useMediaQuery(WIDE_LAYOUT);
  const [showCaptionTools, setShowCaptionTools] = useState(false);
  const {
    currentText,
    historyText,
    translations,
    translationStatus,
    captionsCount,
    isRunning,
    isLoading,
    error,
    status,
    settings,
    // Timeline
    timeline,
    isSummaryLoading,
    isQuestionsLoading,
    generateSummaryToTimeline,
    generateQuestionsToTimeline,
    addQuestionsToTimeline,
    deleteTimelineItem,
    loadTimelineFromIdeas,
    // Context management
    chatHistoryStats,
    useContextOptimization,
    setUseContextOptimization,
    // Auto-summary for chat
    autoSummaryForChat,
    clearAutoSummaryForChat,
    chatClearSignal,
    // Actions
    startCaptions,
    stopCaptions,
    clearCaptions,
    finalizeLiveText,
    exportCaptions,
    saveSettings,
  } = useCaptions();

  // Get translations based on current language setting
  const t = getTranslations(settings.language);

  // Reload timeline after idea generation (polling approach)
  const [ideaGenerationTrigger, setIdeaGenerationTrigger] = useState(0);

  // Meeting init and greeting state
  const [isInitModalOpen, setIsInitModalOpen] = useState(false);
  const [isGreetingLoading, setIsGreetingLoading] = useState(false);

  // Simple mode state - shows only live transcription
  const [simpleMode, setSimpleMode] = useState(false);
  const [pinned, setPinned] = useState(false);

  // The window is only transparent on Linux (tauri.linux.conf.json).
  const bgAlpha = isLinux ? settings.window_opacity ?? 1 : 1;
  const seeThrough = bgAlpha < 1;
  useEffect(() => {
    if (seeThrough) applySeeThroughStyles();
  }, [seeThrough]);

  const [showPinHint, setShowPinHint] = useState(false);
  useEffect(() => {
    if (!showPinHint) return;
    const timer = setTimeout(() => setShowPinHint(false), 8000);
    return () => clearTimeout(timer);
  }, [showPinHint]);

  const togglePinned = async () => {
    const next = !pinned;
    try {
      const win = getCurrentWindow();
      await win.setAlwaysOnTop(next);
      await win.setVisibleOnAllWorkspaces(next);
      setPinned(next);
      setShowPinHint(next && (await invoke<boolean>('pin_needs_window_menu')));
    } catch (e) {
      console.error('Failed to pin window:', e);
    }
  };

  // External command state for chat (from transcription action buttons)
  const [externalCommand, setExternalCommand] = useState<{ command: string; text: string } | null>(null);

  useEffect(() => {
    if (ideaGenerationTrigger > 0) {
      // Small delay to allow backend to save
      const timer = setTimeout(() => {
        loadTimelineFromIdeas();
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [ideaGenerationTrigger, loadTimelineFromIdeas]);

  // Hide initial loader once settings are loaded
  useEffect(() => {
    if (settings && settings.model_path !== undefined) {
      // Add a small delay for smoother transition
      const timer = setTimeout(() => {
        const loader = document.getElementById('initial-loader');
        if (loader) {
          loader.classList.add('hidden');
          // Remove from DOM after transition
          setTimeout(() => loader.remove(), 300);
        }
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [settings]);

  // Get effective theme considering system preference
  const getEffectiveTheme = (theme: 'light' | 'dark' | 'system'): 'light' | 'dark' => {
    if (theme === 'system') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return theme;
  };

  // Apply theme for Tailwind dark mode - runs on mount and when theme changes
  // Following Tailwind CSS v4 official best practices
  useEffect(() => {
    const applyTheme = () => {
      const root = document.documentElement;
      const effectiveTheme = getEffectiveTheme(settings.theme);

      if (effectiveTheme === 'dark') {
        root.classList.add('dark');
      } else {
        root.classList.remove('dark');
      }
    };

    applyTheme();

    // Listen for system theme changes if using 'system' theme
    // This is the official Tailwind CSS recommended approach
    if (settings.theme === 'system') {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const handleChange = () => applyTheme();

      // Use modern event listener API
      mediaQuery.addEventListener('change', handleChange);

      return () => {
        mediaQuery.removeEventListener('change', handleChange);
      };
    }
  }, [settings.theme]);

  // Toggle theme function
  const toggleTheme = () => {
    const currentEffective = getEffectiveTheme(settings.theme);
    const newTheme: 'light' | 'dark' = currentEffective === 'dark' ? 'light' : 'dark';
    const newSettings: Settings = { ...settings, theme: newTheme };

    // Immediately update the DOM class for instant visual feedback
    const root = document.documentElement;
    if (newTheme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }

    // Then save settings
    saveSettings(newSettings);
  };

  // Meeting init and greeting handlers
  const handleInitMeeting = () => {
    setIsInitModalOpen(true);
  };

  const handleSaveMeetingContext = (context: string, structuredContext: MeetingContext) => {
    const newSettings: Settings = {
      ...settings,
      ai: {
        ...settings.ai,
        api_key: settings.ai?.api_key || '',
        model: GEMINI_MODEL,
        meeting_context: context,
        structured_meeting_context: structuredContext,
      }
    };
    saveSettings(newSettings);
  };

  const handleGenerateGreeting = async () => {
    if (!settings.ai?.api_key) return;

    setIsGreetingLoading(true);
    try {
      const { title, script } = await generateMeetingGreeting(
        settings.ai.meeting_context,
        historyText,
        settings.ai.api_key,
        GEMINI_MODEL
      );

      // Add to chat history (timeline)
      await invoke('add_chat_entry', {
        entry: {
          id: crypto.randomUUID(),
          timestamp: Date.now(),
          entry_type: 'greeting',
          content: script,
          metadata: { title }
        }
      });

      // Reload timeline with a small delay to ensure backend has written the file
      setTimeout(() => {
        loadTimelineFromIdeas();
      }, 100);
    } catch (error) {
      console.error('Failed to generate greeting:', error);
    } finally {
      setIsGreetingLoading(false);
    }
  };

  const historyPanel = (
    <HistoryDisplay
      text={historyText}
      fontSize={settings.font_size}
      apiKey={settings.ai?.api_key}
      model={GEMINI_MODEL}
      onIdeaAdded={() => setIdeaGenerationTrigger(prev => prev + 1)}
      onQuestionsGenerated={addQuestionsToTimeline}
      translationLanguage={settings.ai?.translation_language}
      t={t}
      onAddCommandToChat={(command, text) => {
        setExternalCommand({ command, text });
      }}
      onFinalizeLiveText={finalizeLiveText}
      offlineTranslations={translations}
      translationStatus={translationStatus}
    />
  );

  const renderControlBar = (section: 'all' | 'compact', extraMenuItems?: ReactNode) => (
    <ControlBar
      section={section}
      extraMenuItems={extraMenuItems}
      isRunning={isRunning}
      isLoading={isLoading}
      status={status}
      error={error}
      onStart={startCaptions}
      onStop={stopCaptions}
      onClear={clearCaptions}
      modelPath={settings.model_path}
      onGenerateSummary={generateSummaryToTimeline}
      onGenerateQuestions={generateQuestionsToTimeline}
      isSummaryLoading={isSummaryLoading}
      isQuestionsLoading={isQuestionsLoading}
      hasApiKey={!!settings.ai?.api_key}
      hasTranscript={captionsCount > 0}
      onInitMeeting={handleInitMeeting}
      onGenerateGreeting={handleGenerateGreeting}
      isGreetingLoading={isGreetingLoading}
      hasMeetingContext={!!settings.ai?.structured_meeting_context || !!settings.ai?.meeting_context}
      t={t}
      onAddCommandToChat={(command, text) => {
        setExternalCommand({ command, text: text || '' });
      }}
    />
  );

  const aiPanel = (
    <AIPanel
      timeline={timeline}
      onDeleteTimelineItem={deleteTimelineItem}
      onIdeaAdded={() => setIdeaGenerationTrigger(prev => prev + 1)}
      hasApiKey={!!settings.ai?.api_key}
      fontSize={settings.font_size}
      transcriptText={historyText}
      apiKey={settings.ai?.api_key || ''}
      model={GEMINI_MODEL}
      t={t}
      translationLanguage={settings.ai?.translation_language}
      chatHistoryStats={chatHistoryStats}
      useContextOptimization={useContextOptimization}
      onToggleContextOptimization={setUseContextOptimization}
      settings={settings}
      onSettingsChange={saveSettings}
      externalCommand={externalCommand}
      onExternalCommandProcessed={() => setExternalCommand(null)}
      autoSummaryForChat={autoSummaryForChat}
      onAutoSummaryProcessed={clearAutoSummaryForChat}
      chatClearSignal={chatClearSignal}
    />
  );

  // Wide: captions column (live, history, all controls) beside the chat.
  const renderCaptionsWide = () => (
    <div className="flex flex-1 p-3 gap-3 min-h-0">
      <div className="flex-[5] flex flex-col gap-2 min-w-0 min-h-0">
        <TranscriptionDisplay text={currentText} fontSize={settings.font_size} />
        <div className="flex-1 min-h-0 overflow-hidden">{historyPanel}</div>
        {renderControlBar('all')}
      </div>
      <div className="flex-[5] flex flex-col min-w-0 min-h-0">{aiPanel}</div>
    </div>
  );

  // Narrow: live caption strip with Start/Stop on top, history + AI buttons behind a toggle,
  // chat fills the rest.
  const renderCaptionsNarrow = () => (
    <div className="flex flex-1 flex-col p-2 gap-2 min-h-0">
      <div className="shrink-0 flex flex-col gap-2">
        <div className="flex gap-1.5 items-start">
          <div className="flex-1 min-w-0 max-h-36 overflow-y-auto rounded-lg">
            <TranscriptionDisplay text={currentText} fontSize={settings.font_size} />
          </div>
          {renderControlBar('compact', (
            <button
              onClick={() => setShowCaptionTools(v => !v)}
              className="w-full flex items-center gap-1 px-3 py-1 text-xs text-left whitespace-nowrap hover:bg-gray-100 dark:hover:bg-[#21262D]"
            >
              {showCaptionTools ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              {t.history}{captionsCount > 0 && ` · ${captionsCount} ${t.words}`}
            </button>
          ))}
        </div>
        {error && (
          <div className="p-2 text-xs text-red-700 bg-red-100 dark:bg-red-900/20 dark:text-red-400 border border-red-200 dark:border-red-900/30 rounded-md">
            {error}
          </div>
        )}
        {showCaptionTools && (
          <div className="h-[38vh] flex flex-col gap-2 min-h-0">
            <div className="flex-1 min-h-0 overflow-hidden">{historyPanel}</div>
          </div>
        )}
      </div>
      <div className="flex-1 flex flex-col min-h-0">{aiPanel}</div>
    </div>
  );

  const renderSettingsContent = () => (
    <div className="h-full overflow-auto">
      <SettingsPanel
        settings={settings}
        onSettingsChange={saveSettings}
        onExport={exportCaptions}
        captionsCount={captionsCount}
        disabled={isRunning}
        onThemeToggle={toggleTheme}
        effectiveTheme={getEffectiveTheme(settings.theme)}
        t={t}
      />
    </div>
  );

  const renderAboutContent = () => (
    <div className="h-full overflow-auto">
      <AboutPanel t={t} />
    </div>
  );

  const renderKnowledgeContent = () => (
    <div className="h-full overflow-hidden bg-white dark:bg-[#0D1117] rounded-lg shadow-md border border-gray-200 dark:border-[#30363D]">
      <KnowledgePanel t={t} />
    </div>
  );

  // Simple mode view - only live transcription
  const renderSimpleMode = () => (
    <div className="flex items-center justify-center h-full p-3 sm:p-8">
      <div className="w-full max-w-4xl">
        <div className="bg-white dark:bg-[#0D1117] rounded-lg shadow-lg p-4 sm:p-8 border-2 border-indigo-500">
          <div className="text-center">
            <div className="text-sm font-semibold text-indigo-600 dark:text-indigo-400 tracking-wider mb-4">
              Live transcription
            </div>
            <div
              className="text-gray-900 dark:text-white leading-relaxed min-h-[100px] whitespace-pre-wrap lowercase"
              style={{ fontSize: `${settings.font_size * 1.2}px` }}
            >
              {currentText || (
                <span className="text-gray-500 dark:text-neutral-300 italic">
                  {isRunning ? 'Listening...' : 'Start captions to see live transcription'}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div
      className={`flex flex-col h-screen bg-gray-100 dark:bg-[#010409] text-gray-900 dark:text-white ${settings.text_color ? 'custom-text' : ''} ${seeThrough ? 'see-through' : ''}`}
      style={{ '--bg-alpha': bgAlpha, '--custom-text': settings.text_color } as React.CSSProperties}
    >
      <ResizeHandles />
      {/* Title Bar */}
      <TitleBar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        t={t}
        simpleMode={simpleMode}
        onToggleSimpleMode={() => setSimpleMode(!simpleMode)}
        pinned={pinned}
        onTogglePinned={togglePinned}
      />
      {showPinHint && (
        <div
          className="mx-2 mt-2 px-3 py-2 text-xs rounded-md border border-gray-300 dark:border-[#30363D] bg-white dark:bg-[#161B22] cursor-pointer"
          onClick={() => setShowPinHint(false)}
        >
          {t.pinWaylandHint}
        </div>
      )}

      {/* Main Content Area */}
      {simpleMode ? (
        renderSimpleMode()
      ) : activeTab === 'captions' ? (
        isWide ? renderCaptionsWide() : renderCaptionsNarrow()
      ) : (
        <div className="flex flex-1 flex-col p-2 sm:p-3 min-h-0 min-w-0">
          {activeTab === 'knowledge'
            ? renderKnowledgeContent()
            : activeTab === 'settings'
              ? renderSettingsContent()
              : renderAboutContent()}
        </div>
      )}

      {/* Meeting Init Modal */}
      <InitMeetingModal
        isOpen={isInitModalOpen}
        onClose={() => setIsInitModalOpen(false)}
        onSave={handleSaveMeetingContext}
        initialContext={settings.ai?.structured_meeting_context}
      />
    </div>
  );
}

export default App;
