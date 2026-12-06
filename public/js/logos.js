import { icon } from './icons.js';

function escAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 插件图标：优先显示企业/组织/软件的真实 logo，加载失败时逐级回退，
 * 最后回到内置线性图标。
 */
export function brandLogo(item, size = 22) {
  const iconName = item?.icon || 'square';
  const fallback = `<span class="brand-fallback">${icon(iconName, size)}</span>`;
  const sources = [];
  if (item?.logoUrl) sources.push(item.logoUrl);
  const domain = String(item?.logoDomain || '').trim();
  if (domain) {
    sources.push(`https://www.google.com/s2/favicons?sz=128&domain=${encodeURIComponent(domain)}`);
    sources.push(`https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`);
    sources.push(`https://favicon.cccyun.cc/${encodeURIComponent(domain)}`);
  }
  if (!sources.length) return `<span class="brand-logo-wrap">${fallback}</span>`;
  const [first, ...rest] = sources;
  return `<span class="brand-logo-wrap">${fallback}<img class="brand-logo" src="${escAttr(first)}" data-logo-sources="${escAttr(rest.join('|'))}" alt="" loading="lazy" referrerpolicy="no-referrer" /></span>`;
}
