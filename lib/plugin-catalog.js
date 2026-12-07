import { TOOL_PLUGINS, TOOL_SECTIONS } from './tool-catalog.js';
import { SKILLS, SKILL_SECTIONS } from './skill-catalog.js';
import { LOGO_BY_DOMAIN, LOGO_BY_GITHUB_OWNER } from './logo-assets.js';

export { TOOL_PLUGINS, TOOL_SECTIONS, SKILLS, SKILL_SECTIONS };

export const CATALOG = [...TOOL_PLUGINS, ...SKILLS];

export const DEFAULT_ENABLED_IDS = CATALOG.map((item) => item.id);

const SECTION_MAP = new Map([
  ...TOOL_SECTIONS.map((section) => [`tool:${section.id}`, section]),
  ...SKILL_SECTIONS.map((section) => [`skill:${section.id}`, section])
]);

export function sectionOf(item) {
  if (!item) return null;
  return SECTION_MAP.get(`${item.type}:${item.section}`) || null;
}

export function sectionName(item) {
  return sectionOf(item)?.name || item?.category || '';
}

export function getCatalogItem(id) {
  return CATALOG.find((item) => item.id === id) || null;
}

export function skillsFor(pluginIds = []) {
  const set = new Set(pluginIds);
  return SKILLS.filter((skill) => set.has(skill.id));
}

export function toolsFor(pluginIds = []) {
  const set = new Set(pluginIds);
  return TOOL_PLUGINS.filter((tool) => set.has(tool.id));
}

export function mcpCatalogItem(server = {}) {
  return {
    id: `mcp:${server.id}`,
    type: 'tool',
    section: server.section || 'other',
    name: server.name || server.command || '外部工具服务',
    description: server.description || `已连接的外部工具服务（${server.command || 'stdio'}）。`,
    icon: server.icon || 'plug',
    kind: 'mcp',
    source: '已连接',
    tags: ['外部服务', ...(Array.isArray(server.tags) ? server.tags : [])],
    auth: [],
    authOptional: true,
    serverId: server.id,
    command: server.command || '',
    args: Array.isArray(server.args) ? server.args : [],
    enabledDefault: true
  };
}

export function authFields(item) {
  if (!item || !Array.isArray(item.auth)) return [];
  return item.auth.filter((field) => field && field.key);
}

export function missingAuthFields(item, credentials = {}) {
  if (!item) return [];
  if (item.authOptional) return [];
  if (item.kind === 'mcp' && item.serverId) return [];
  const values = credentials && typeof credentials === 'object' ? credentials : {};
  return authFields(item).filter((field) => !field.optional && !String(values[field.key] ?? '').trim());
}

export function requiredAuthFields(item) {
  return authFields(item).filter((field) => !field.optional);
}

export function optionalAuthFields(item) {
  return authFields(item).filter((field) => field.optional);
}

export function isConfigured(item, credentials = {}) {
  if (!item) return true;
  if (item.kind === 'mcp') return Boolean(item.serverId) || missingAuthFields(item, credentials).length === 0;
  return missingAuthFields(item, credentials).length === 0;
}

const BRAND_SUBDOMAINS = new Set([
  'www', 'api', 'open', 'dev', 'rest', 'restapi', 'push2', 'searchapi', 'geoapi',
  'devapi', 'export', 'eutils', 'sousuo', 'static', 'hub', 'registry', 'search',
  'd', 'poll', 'openapi', 'developer', 'work', 'quantapi', 'async', 'm', 'wap',
  'data', 'quote', 'finance', 'files'
]);

export function brandDomainOf(item = {}) {
  if (item.brand) return String(item.brand).trim();
  for (const raw of [item.endpoint, item.docsUrl, item.repo]) {
    const value = String(raw || '').trim();
    if (!/^https?:\/\//i.test(value)) continue;
    try {
      const parts = new URL(value).hostname.toLowerCase().split('.').filter(Boolean);
      while (parts.length > 2 && BRAND_SUBDOMAINS.has(parts[0])) parts.shift();
      if (parts.length >= 2) return parts.join('.');
    } catch { /* try next */ }
  }
  return '';
}

export function logoFields(item = {}) {
  if (item.logoUrl) return { logoUrl: item.logoUrl, logoDomain: item.logoDomain || '' };
  // 技能是方法论，保留各自的语义图标；品牌 logo 用于工具、企业与外部服务。
  if (item.type === 'skill') return { logoUrl: '', logoDomain: '' };
  if (item.kind === 'mcp' && String(item.source || '').includes('/')) {
    const owner = String(item.source).split('/')[0].trim();
    if (owner) {
      const local = LOGO_BY_GITHUB_OWNER[owner.toLowerCase()] || '';
      return { logoUrl: local || `https://github.com/${owner}.png?size=80`, logoDomain: 'github.com' };
    }
  }
  const domain = brandDomainOf(item);
  return domain ? { logoUrl: LOGO_BY_DOMAIN[domain] || '', logoDomain: domain } : { logoUrl: '', logoDomain: '' };
}

export function isCatalogEnabled(item, enabledMap = {}) {
  if (!item) return false;
  return enabledMap[item.id] !== false;
}

export const WORKBENCH_PRESETS = [
  {
    id: 'preset-research',
    name: '学术研究',
    description: '检索论文、精读来源、系统综述与规范引用。',
    label: '研究',
    icon: 'microscope',
    pluginIds: ['web-search', 'web-reader', 'files', 'arxiv-search', 'openalex-search', 'crossref-search', 'pubmed-search', 'law-search', 'acad-lit-review', 'acad-research-design', 'acad-paper-writing', 'acad-systematic-review', 'acad-stats']
  },
  {
    id: 'preset-writing',
    name: '内容创作',
    description: '从选题、长文、文案到短视频与 AI 短剧。',
    label: '创作',
    icon: 'feather',
    pluginIds: ['web-search', 'web-reader', 'files', 'image-gen', 'content-longform', 'content-copy', 'content-story', 'content-video', 'content-short-drama', 'content-humanize']
  },
  {
    id: 'preset-office',
    name: '办公交付',
    description: '文档、表格、演示、邮件与会议纪要。',
    label: '办公',
    icon: 'clipboard',
    pluginIds: ['files', 'officecli', 'ppt-master', 'csv-analyze', 'ics-create', 'office-docx', 'office-xlsx', 'office-pptx', 'office-pdf', 'office-meeting', 'office-email', 'office-sop']
  },
  {
    id: 'preset-finance',
    name: '金融分析',
    description: '行情、公告、宏观数据、估值与尽调。',
    label: '金融',
    icon: 'chart',
    pluginIds: ['web-search', 'files', 'eastmoney-quote', 'ths-quote', 'ifind-quant', 'cninfo-announcement', 'sec-edgar-search', 'fred-series', 'biz-dcf', 'biz-three-statement', 'biz-market-sizing', 'biz-investment-memo', 'biz-due-diligence']
  },
  {
    id: 'preset-code',
    name: '代码工坊',
    description: '写代码、运行验证、审查、调试与安全审计。',
    label: '工程',
    icon: 'terminal',
    pluginIds: ['files', 'code-interpreter', 'github-search', 'npm-info', 'pypi-info', 'stackoverflow-search', 'eng-code-review', 'eng-debug', 'eng-system-design', 'eng-testing', 'eng-security']
  },
  {
    id: 'preset-growth',
    name: '增长营销',
    description: '平台策划、品牌定位、SEO、增长实验与公关。',
    label: '营销',
    icon: 'spark',
    pluginIds: ['web-search', 'web-reader', 'files', 'mkt-xiaohongshu', 'mkt-douyin', 'mkt-seo', 'mkt-growth', 'mkt-brand', 'mkt-campaign', 'mkt-kol', 'mkt-crisis']
  }
];

export const KIMI_PLUGIN_IDS = new Set();
