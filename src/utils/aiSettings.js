const KEY = 'market_research_ai_settings';
export function loadAiSettings() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { provider: 'panel', providerId: value.providerId || '', model: value.model || '', fallbackModels: [] };
  } catch { return { provider: 'panel', providerId: '', model: '', fallbackModels: [] }; }
}
export function saveAiSettings(settings = {}) {
  const value = { providerId: settings.providerId || '', model: settings.model || '' };
  try { localStorage.setItem(KEY, JSON.stringify(value)); } catch { /* storage unavailable */ }
  return { provider: 'panel', ...value, fallbackModels: [] };
}
