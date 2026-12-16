import { useState } from 'react';
import { open, save } from '@tauri-apps/plugin-dialog';
import { Settings, GEMINI_MODEL, GeminiModel, TranslationLanguage, TRANSLATION_LANGUAGES, AppLanguage } from '../types';
import { Translations } from '../translations';
import { isLinux } from '../platform';

const TEXT_COLOR_PRESETS = ['#ffffff', '#d4d4d4', '#a3a3a3', '#525252', '#000000'];

interface Props {
  settings: Settings;
  onSettingsChange: (settings: Settings) => void;
  onExport: (filePath: string) => Promise<boolean>;
  captionsCount: number;
  disabled?: boolean;
  onThemeToggle: () => void;
  effectiveTheme: 'light' | 'dark';
  t: Translations;
}

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="pt-4 mt-4 first:mt-0 first:pt-0 first:border-t-0 border-t border-gray-200 dark:border-gray-700">
    <div className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider mb-3">
      {title}
    </div>
    <div className="flex flex-col gap-4">{children}</div>
  </div>
);

const SettingRow: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex flex-col items-stretch gap-1 sm:flex-row sm:items-center sm:gap-4">
    <label className="sm:w-28 text-sm text-gray-800 dark:text-gray-300 shrink-0">{label}</label>
    <div className="flex-1 min-w-0">{children}</div>
  </div>
);

export function SettingsPanel({
  settings,
  onSettingsChange,
  onExport,
  captionsCount,
  disabled,
  onThemeToggle,
  effectiveTheme,
  t,
}: Props) {
  const [isExporting, setIsExporting] = useState(false);

  const handleSelectModel = async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: 'April Model', extensions: ['april'] }],
        title: 'Select April ASR Model',
      });
      if (selected) {
        onSettingsChange({ ...settings, model_path: selected as string });
      }
    } catch (e) {
      console.error('Failed to select model:', e);
    }
  };

  const handleExport = async () => {
    if (captionsCount === 0) return;
    setIsExporting(true);
    try {
      const filePath = await save({
        filters: [{ name: 'Text File', extensions: ['txt'] }],
        title: 'Export Captions',
        defaultPath: `captions-${new Date().toISOString().slice(0, 10)}.txt`,
      });
      if (filePath) {
        await onExport(filePath);
      }
    } catch (e) {
      console.error('Failed to export:', e);
    } finally {
      setIsExporting(false);
    }
  };

  const handleApiKeyChange = (apiKey: string) => {
    onSettingsChange({
      ...settings,
      ai: {
        ...settings.ai,
        api_key: apiKey,
        model: GEMINI_MODEL,
        translation_language: settings.ai?.translation_language,
      },
    });
  };

  const handleModelChange = (model: GeminiModel) => {
    onSettingsChange({
      ...settings,
      ai: {
        ...settings.ai,
        api_key: settings.ai?.api_key || '',
        model,
        translation_language: settings.ai?.translation_language,
      },
    });
  };

  const handleTranslationLanguageChange = (language: TranslationLanguage) => {
    onSettingsChange({
      ...settings,
      ai: {
        ...settings.ai,
        api_key: settings.ai?.api_key || '',
        model: GEMINI_MODEL,
        translation_language: language,
      },
    });
  };

  const handleExternalKnowledgeChange = (checked: boolean) => {
    onSettingsChange({
      ...settings,
      ai: {
        ...settings.ai,
        api_key: settings.ai?.api_key || '',
        model: GEMINI_MODEL,
        use_external_knowledge: checked,
      },
    });
  };

  const modelFileName = settings.model_path
    ? settings.model_path.split(/[\\/]/).pop()
    : 'No model selected';

  return (
    <div className="p-4 bg-white dark:bg-[#0D1117] rounded-lg text-sm">
      <Section title={t.speechRecognition}>
        <SettingRow label={`${t.asrModel}:`}>
          <div className="flex gap-2">
            <input
              type="text"
              value={modelFileName}
              readOnly
              className="flex-1 w-full px-3 py-2 text-sm bg-gray-100 dark:bg-[#0D1117] border border-gray-300 dark:border-[#30363D] rounded-md text-gray-900 dark:text-white truncate"
              title={settings.model_path || t.noModelSelected}
            />
            <button
              onClick={handleSelectModel}
              disabled={disabled}
              className="px-4 py-2 text-sm font-semibold bg-slate-200 dark:bg-[#21262D] text-slate-900 dark:text-white rounded-md hover:bg-slate-300 dark:hover:bg-[#30363D] disabled:opacity-50"
            >
              {t.browse}
            </button>
          </div>
        </SettingRow>

        <SettingRow label={`${t.audioSource}:`}>
          <div className="flex">
            <button
              className={`px-4 py-2 text-sm rounded-l-md border border-r-0 transition-colors ${settings.audio_source === 'mic' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-transparent border-slate-300 dark:border-[#30363D] text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-[#21262D]'}`}
              onClick={() => onSettingsChange({ ...settings, audio_source: 'mic' })}
              disabled={disabled}
            >
              {t.microphone}
            </button>
            <button
              className={`px-4 py-2 text-sm rounded-r-md border transition-colors ${settings.audio_source === 'monitor' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-transparent border-slate-300 dark:border-[#30363D] text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-[#21262D]'}`}
              onClick={() => onSettingsChange({ ...settings, audio_source: 'monitor' })}
              disabled={disabled}
            >
              {t.systemAudio}
            </button>
          </div>
        </SettingRow>
      </Section>

      <Section title={t.aiSettings}>
        <SettingRow label={`${t.apiKey}:`}>
          <input
            type="password"
            value={settings.ai?.api_key || ''}
            onChange={(e) => handleApiKeyChange(e.target.value)}
            placeholder={t.apiKeyPlaceholder}
            className="w-full px-3 py-2 text-sm bg-gray-100 dark:bg-[#0D1117] border border-gray-300 dark:border-[#30363D] rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </SettingRow>

        <SettingRow label={`${t.aiModel}:`}>
          <select
            value={GEMINI_MODEL}
            onChange={(e) => handleModelChange(e.target.value as GeminiModel)}
            className="w-full px-3 py-2 text-sm bg-gray-100 dark:bg-[#0D1117] border border-gray-300 dark:border-[#30363D] rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500 appearance-none"
          >
            <option value={GEMINI_MODEL}>Gemini 3.8 Flash</option>
          </select>
        </SettingRow>

        <SettingRow label={`${t.translation}:`}>
          <select
            value={settings.ai?.translation_language || 'none'}
            onChange={(e) => handleTranslationLanguageChange(e.target.value as TranslationLanguage)}
            className="w-full px-3 py-2 text-sm bg-gray-100 dark:bg-[#0D1117] border border-gray-300 dark:border-[#30363D] rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500 appearance-none"
          >
            {Object.entries(TRANSLATION_LANGUAGES).map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </SettingRow>

        <SettingRow label={`${t.generalKnowledge}:`}>
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.ai?.use_external_knowledge ?? false}
              onChange={(e) => handleExternalKnowledgeChange(e.target.checked)}
              className="mt-0.5 w-4 h-4 shrink-0 cursor-pointer"
            />
            <span className="text-xs opacity-80">{t.allowGeneralKnowledgeHint}</span>
          </label>
        </SettingRow>
      </Section>

      <Section title={t.display}>
        <SettingRow label={`${t.appLanguage}:`}>
          <select
            value={settings.language}
            onChange={(e) => onSettingsChange({ ...settings, language: e.target.value as AppLanguage })}
            className="w-full px-3 py-2 text-sm bg-gray-100 dark:bg-[#0D1117] border border-gray-300 dark:border-[#30363D] rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500 appearance-none"
          >
            <option value="en">English</option>
            <option value="vi">Tiếng Việt</option>
          </select>
        </SettingRow>

        <SettingRow label={`${t.theme}:`}>
          <div className="flex gap-2 items-center">
            <button
              onClick={onThemeToggle}
              className="px-4 py-2 text-sm font-semibold bg-slate-200 dark:bg-[#21262D] text-slate-900 dark:text-white rounded-md hover:bg-slate-300 dark:hover:bg-[#30363D] flex items-center gap-2"
            >
              <span>{effectiveTheme === 'dark' ? '☀️' : '🌙'}</span>
              <span>{t.switchTo} {effectiveTheme === 'dark' ? t.lightMode : t.darkMode} Mode</span>
            </button>
          </div>
        </SettingRow>

        <SettingRow label={`${t.fontSize}: ${settings.font_size}px`}>
          <input
            type="range"
            min="14"
            max="48"
            value={settings.font_size}
            onChange={(e) => onSettingsChange({ ...settings, font_size: parseInt(e.target.value) })}
            className="w-full h-2 bg-gray-200 dark:bg-gray-600 rounded-lg appearance-none cursor-pointer"
          />
        </SettingRow>

        {isLinux && (
          <SettingRow label={`${t.windowOpacity}: ${Math.round((settings.window_opacity ?? 1) * 100)}%`}>
            <input
              type="range"
              min="10"
              max="100"
              value={Math.round((settings.window_opacity ?? 1) * 100)}
              onChange={(e) => onSettingsChange({ ...settings, window_opacity: parseInt(e.target.value) / 100 })}
              className="w-full h-2 bg-gray-200 dark:bg-gray-600 rounded-lg appearance-none cursor-pointer"
            />
          </SettingRow>
        )}

        <SettingRow label={`${t.textColor}:`}>
          <div className="flex flex-wrap items-center gap-2">
            {TEXT_COLOR_PRESETS.map((color) => (
              <button
                key={color}
                onClick={() => onSettingsChange({ ...settings, text_color: color })}
                style={{ backgroundColor: color }}
                className={`w-6 h-6 rounded-full border-2 ${
                  settings.text_color === color ? 'border-indigo-500' : 'border-gray-300 dark:border-[#30363D]'
                }`}
                title={color}
              />
            ))}
            <input
              type="color"
              value={settings.text_color || '#e6edf3'}
              onChange={(e) => onSettingsChange({ ...settings, text_color: e.target.value })}
              className="w-8 h-6 p-0 border-0 bg-transparent cursor-pointer"
              title={t.textColor}
            />
            <button
              onClick={() => onSettingsChange({ ...settings, text_color: undefined })}
              className={`px-2 py-1 text-xs rounded-md ${
                settings.text_color
                  ? 'bg-slate-200 dark:bg-[#21262D] text-slate-900 dark:text-white hover:bg-slate-300 dark:hover:bg-[#30363D]'
                  : 'bg-indigo-600 text-white'
              }`}
            >
              {t.themeDefault}
            </button>
          </div>
        </SettingRow>
      </Section>

      <Section title={t.data}>
        <SettingRow label={`${t.export}:`}>
          <button
            className="px-4 py-2 text-sm font-semibold bg-gray-200 dark:bg-gray-700 text-gray-900 dark:text-gray-200 rounded-md hover:bg-gray-300 dark:hover:bg-gray-600 disabled:opacity-50"
            onClick={handleExport}
            disabled={captionsCount === 0 || isExporting}
          >
            {isExporting ? t.exporting : `${t.exportCaptions} (${captionsCount} ${t.words})`}
          </button>
        </SettingRow>
      </Section>
    </div>
  );
}
