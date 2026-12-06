/**
 * 外观主题：浅色 / 夜间 / 跟随系统。
 * 设置保存在 settings.ui.theme，同时镜像到 localStorage，
 * 让 index.html 在首屏渲染前就能套用主题，避免闪白。
 */

export const THEME_PREFS = ['light', 'dark', 'system'];
export const THEME_LABELS = {
  light: '浅色',
  dark: '夜间',
  system: '跟随系统'
};

const STORAGE_KEY = 'cuti-theme';
const THEME_COLORS = {
  light: '#f7f7f4',
  dark: '#111311'
};

let media = null;

export function normalizeTheme(value) {
  const pref = String(value || '');
  return THEME_PREFS.includes(pref) ? pref : 'light';
}

export function systemPrefersDark() {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

export function resolveTheme(value) {
  const pref = normalizeTheme(value);
  if (pref === 'system') return systemPrefersDark() ? 'dark' : 'light';
  return pref;
}

export function currentThemePref() {
  return normalizeTheme(document.documentElement.dataset.themePref || 'light');
}

export function applyTheme(value, { persist = false } = {}) {
  const pref = normalizeTheme(value);
  const resolved = resolveTheme(pref);
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.dataset.themePref = pref;
  root.style.colorScheme = resolved;

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLORS[resolved] || THEME_COLORS.light);

  if (persist) {
    try { localStorage.setItem(STORAGE_KEY, pref); } catch { /* storage disabled */ }
  }

  bindSystemListener();
  return resolved;
}

function bindSystemListener() {
  if (media || typeof window === 'undefined' || !window.matchMedia) return;
  media = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => {
    if (currentThemePref() === 'system') applyTheme('system', { persist: false });
  };
  if (media.addEventListener) media.addEventListener('change', onChange);
  else media.addListener?.(onChange);
}
