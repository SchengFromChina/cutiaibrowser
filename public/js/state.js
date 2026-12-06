export const state = {
  ready: false,
  bootstrap: null,
  settings: null,
  cutiai: null,
  plugins: null,
  workbench: null,
  conversations: [],
  historyTotal: 0,
  historyOffset: 0,
  historyHasMore: true,
  historyQuery: '',
  notifications: [],
  unread: 0,
  currentConversation: null,
  route: { name: 'home', params: {} },
  streaming: false,
  cleanup: null,
  draft: {
    providerId: '',
    model: '',
    pluginIds: null,
    files: [],
    thinking: 'standard'
  }
};

export function enabledPluginIds() {
  if (!state.plugins?.enabled) return ['web-search', 'web-reader', 'files', 'code-interpreter'];
  const ids = Object.entries(state.plugins.enabled)
    .filter(([, value]) => value !== false)
    .map(([id]) => id);
  for (const base of ['web-search', 'web-reader', 'files', 'code-interpreter']) {
    if (!ids.includes(base) && state.plugins.enabled[base] !== false) ids.push(base);
  }
  return [...new Set(ids)];
}

export function defaultProvider() {
  const settings = state.settings;
  if (!settings) return null;
  return settings.providers.find((p) => p.id === settings.activeProviderId) || settings.providers[0] || null;
}

export function providerById(id) {
  return state.settings?.providers.find((p) => p.id === id) || null;
}

export function pluginById(id) {
  return state.plugins?.catalog?.find((item) => item.id === id) || null;
}

export function pluginLabel(id) {
  if (id.startsWith('mcp:')) {
    const server = state.plugins?.mcpServers?.find((s) => s.id === id.slice(4));
    return server?.name || id;
  }
  return pluginById(id)?.name || id;
}

export function draftPlugins() {
  if (Array.isArray(state.draft.pluginIds)) return state.draft.pluginIds;
  return enabledPluginIds();
}

export const THINKING_LEVELS = [
  { id: 'fast', label: '快速', hint: '直接给结论' },
  { id: 'standard', label: '标准', hint: '平衡深度与速度' },
  { id: 'deep', label: '极致', hint: '深入拆解与验证' }
];

export function thinkingById(id) {
  return THINKING_LEVELS.find((item) => item.id === id) || THINKING_LEVELS[1];
}

export function resetDraft() {
  const settings = state.settings;
  state.draft = {
    providerId: settings?.activeProviderId || '',
    model: settings?.activeModel || '',
    pluginIds: enabledPluginIds(),
    files: [],
    thinking: settings?.context?.thinking || 'standard'
  };
}

export function modelValue() {
  const provider = providerById(state.draft.providerId) || defaultProvider();
  return {
    providerId: provider?.id || '',
    model: state.draft.model || provider?.model || provider?.models?.[0] || ''
  };
}

export function providerModelOptions(selectedProviderId, selectedModel) {
  const providers = state.settings?.providers || [];
  const options = [];
  for (const provider of providers) {
    const models = provider.models?.length ? provider.models : (provider.model ? [provider.model] : []);
    if (!models.length) models.push('');
    for (const model of models) {
      options.push({
        providerId: provider.id,
        providerName: provider.name,
        model,
        value: `${provider.id}|${model}`,
        selected: provider.id === selectedProviderId && (model === selectedModel || (!selectedModel && provider.model === model))
      });
    }
  }
  return options;
}

export function parseModelValue(value) {
  const index = String(value || '').indexOf('|');
  if (index < 0) return { providerId: value, model: '' };
  return { providerId: value.slice(0, index), model: value.slice(index + 1) };
}

export function displayModel(providerId, model) {
  const provider = providerById(providerId);
  return {
    providerName: provider?.name || '未配置',
    model: model || provider?.model || '未选择模型'
  };
}
