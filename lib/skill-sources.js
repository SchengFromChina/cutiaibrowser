/**
 * 内置技能 → GitHub 完整技能目录映射。
 *
 * path 指向仓库中包含 SKILL.md 的目录；空字符串表示仓库根目录。
 * repo 可选：不填时使用技能条目的 repo / source；填写后可跨仓库取用完整技能。
 * 没有映射的技能仍会按 id / 标签在来源仓库里自动匹配；匹配不到时回退到
 * lib/skill-catalog.js 里的内置方法。
 */
export const SKILL_GITHUB_PATHS = {
  /* ------------------------------ 办公效率 ------------------------------ */
  'office-docx': { repo: 'anthropics/skills', path: 'skills/docx' },
  'office-xlsx': { repo: 'anthropics/skills', path: 'skills/xlsx' },
  'office-pptx': { repo: 'anthropics/skills', path: 'skills/pptx' },
  'office-pdf': { repo: 'anthropics/skills', path: 'skills/pdf' },
  'office-meeting': { repo: 'alirezarezvani/claude-skills', path: 'productivity/meetings/skills/meetings' },
  'office-email': { repo: 'alirezarezvani/claude-skills', path: 'productivity/email/skills/inbox-triage' },
  'office-schedule': { repo: 'alirezarezvani/claude-skills', path: 'productivity/weekly-review/skills/weekly-review' },
  'office-sop': { repo: 'alirezarezvani/claude-skills', path: 'business-operations/skills/process-mapper' },
  'office-resume': { repo: 'alirezarezvani/claude-skills', path: 'engineering/autoresearch-agent/skills/ar-resume' },
  'office-form': { repo: 'alirezarezvani/claude-skills', path: 'marketing-skill/skills/form-cro' },

  /* ------------------------------ 商业金融 ------------------------------ */
  'biz-dcf': { repo: 'alirezarezvani/claude-skills', path: 'finance/skills/financial-analyst' },
  'biz-three-statement': { repo: 'alirezarezvani/claude-skills', path: 'finance/skills/financial-analyst' },
  'biz-market-sizing': { repo: 'alirezarezvani/claude-skills', path: 'marketing-skill/skills/marketing-strategy-pmm' },
  'biz-unit-economics': { repo: 'alirezarezvani/claude-skills', path: 'finance/skills/financial-analyst' },
  'biz-investment-memo': { repo: 'alirezarezvani/claude-skills', path: 'finance/business-investment-advisor/skills/business-investment-advisor' },
  'biz-due-diligence': { repo: 'alirezarezvani/claude-skills', path: 'finance/business-investment-advisor/skills/business-investment-advisor' },
  'biz-pricing': { repo: 'alirezarezvani/claude-skills', path: 'commercial/skills/pricing-strategist' },
  'biz-budget': { repo: 'alirezarezvani/claude-skills', path: 'commercial/skills/commercial-forecaster' },
  'biz-okr': { repo: 'alirezarezvani/claude-skills', path: 'product-team/skills/product-strategist' },
  'biz-financial-analysis': { repo: 'alirezarezvani/claude-skills', path: 'finance/skills/financial-analyst' },

  /* ------------------------------ 学术研究 ------------------------------ */
  'acad-lit-review': { repo: 'Imbad0202/academic-research-skills', path: 'deep-research' },
  'acad-paper-writing': { repo: 'Imbad0202/academic-research-skills', path: 'academic-paper' },
  'acad-peer-review': { repo: 'Imbad0202/academic-research-skills', path: 'academic-paper-reviewer' },
  'acad-academic-slides': { repo: 'Imbad0202/academic-research-skills', path: 'academic-pipeline' },
  'acad-research-design': { repo: 'K-Dense-AI/scientific-agent-skills', path: 'skills/experimental-design' },
  'acad-systematic-review': { repo: 'K-Dense-AI/scientific-agent-skills', path: 'skills/literature-review' },
  'acad-grant': { repo: 'K-Dense-AI/scientific-agent-skills', path: 'skills/research-grants' },
  'acad-stats': { repo: 'K-Dense-AI/scientific-agent-skills', path: 'skills/statistical-analysis' },
  'acad-reproduction': { repo: 'K-Dense-AI/scientific-agent-skills', path: 'skills/datalad' },
  'acad-qualitative': { repo: 'alirezarezvani/claude-skills', path: 'research-ops/skills/interview-mapper' },

  /* ------------------------------ 内容创作 ------------------------------ */
  'content-copy': { repo: 'coreyhaines31/marketingskills', path: 'skills/copywriting' },
  'content-wechat': { repo: 'coreyhaines31/marketingskills', path: 'skills/content-strategy' },
  'content-longform': { repo: 'alirezarezvani/claude-skills', path: 'marketing-skill/skills/content-creator' },
  'content-book-summary': { repo: 'alirezarezvani/claude-skills', path: 'engineering/book-to-skill/skills/book-to-skill' },
  'content-translate': { repo: 'alirezarezvani/claude-skills', path: 'engineering/i18n-localization/skills/i18n-localization' },
  'content-story': { repo: 'OpenMontageInc/OpenMontage', path: '.agents/skills/visual-style' },
  'content-video': { repo: 'OpenMontageInc/OpenMontage', path: '.agents/skills/video-toolkit' },
  'content-short-drama': { repo: 'OpenMontageInc/OpenMontage', path: '.agents/skills/ai-video-gen' },
  'content-podcast': { repo: 'OpenMontageInc/OpenMontage', path: '.agents/skills/text-to-speech' },
  'content-humanize': { repo: 'blader/humanizer', path: '' },

  /* ------------------------------ 工程研发 ------------------------------ */
  'eng-code-review': { repo: 'addyosmani/agent-skills', path: 'skills/code-review-and-quality' },
  'eng-debug': { repo: 'addyosmani/agent-skills', path: 'skills/debugging-and-error-recovery' },
  'eng-api': { repo: 'addyosmani/agent-skills', path: 'skills/api-and-interface-design' },
  'eng-testing': { repo: 'addyosmani/agent-skills', path: 'skills/test-driven-development' },
  'eng-refactor': { repo: 'addyosmani/agent-skills', path: 'skills/code-simplification' },
  'eng-devops': { repo: 'addyosmani/agent-skills', path: 'skills/ci-cd-and-automation' },
  'eng-data-pipeline': { repo: 'addyosmani/agent-skills', path: 'skills/observability-and-instrumentation' },
  'eng-system-design': { repo: 'affaan-m/ECC', path: 'skills/architecture-decision-records' },
  'eng-ai-integration': { repo: 'affaan-m/ECC', path: 'skills/ai-first-engineering' },
  'eng-security': { repo: 'cloudflare/security-audit-skill', path: 'skills/security-audit' },

  /* ------------------------------ 营销策略 ------------------------------ */
  'mkt-xiaohongshu': { repo: 'coreyhaines31/marketingskills', path: 'skills/social' },
  'mkt-douyin': { repo: 'coreyhaines31/marketingskills', path: 'skills/video' },
  'mkt-seo': { repo: 'coreyhaines31/marketingskills', path: 'skills/ai-seo' },
  'mkt-growth': { repo: 'coreyhaines31/marketingskills', path: 'skills/ab-testing' },
  'mkt-wechat-private': { repo: 'coreyhaines31/marketingskills', path: 'skills/social' },
  'mkt-app-aso': { repo: 'coreyhaines31/marketingskills', path: 'skills/aso' },
  'mkt-brand': { repo: 'alirezarezvani/claude-skills', path: 'marketing-skill/skills/brand-guidelines' },
  'mkt-campaign': { repo: 'alirezarezvani/claude-skills', path: 'marketing-skill/skills/campaign-analytics' },
  'mkt-kol': { repo: 'alirezarezvani/claude-skills', path: 'marketing-skill/skills/social-media-manager' },
  'mkt-crisis': { repo: 'alirezarezvani/claude-skills', path: 'business-operations/skills/internal-comms' },

  /* ------------------------------ 审美设计 ------------------------------ */
  'design-brand': { repo: 'anthropics/skills', path: 'skills/brand-guidelines' },
  'design-color': { repo: 'anthropics/skills', path: 'skills/theme-factory' },
  'design-image-prompt': { repo: 'anthropics/skills', path: 'skills/canvas-design' },
  'design-data-viz': { repo: 'anthropics/skills', path: 'skills/algorithmic-art' },
  'design-ui': { repo: 'nextlevelbuilder/ui-ux-pro-max-skill', path: '.claude/skills/ui-ux-pro-max' },
  'design-anti-slop': { repo: 'Nutlope/hallmark', path: 'skills/hallmark' },
  'design-critique': { repo: 'Nutlope/hallmark', path: 'skills/hallmark' },
  'design-type': { repo: 'alchaincyf/huashu-design', path: '' },
  'design-logo': { repo: 'alchaincyf/huashu-design', path: '' },
  'design-motion': { repo: 'Vincentwei1021/video-shotcraft', path: '' }
};

function repoFromItem(item = {}) {
  const raw = String(item.repo || item.source || '').trim();
  if (!raw) return '';
  const url = raw.match(/github\.com[/:]([^/]+)\/([^/#]+)/i);
  if (url) return `${url[1]}/${url[2].replace(/\.git$/i, '')}`;
  const slug = raw.match(/^([\w.-]+)\/([\w.-]+)$/);
  return slug ? `${slug[1]}/${slug[2].replace(/\.git$/i, '')}` : '';
}

/** 返回技能的 GitHub 来源；没有来源时返回 null。 */
export function githubSourceFor(item = {}) {
  if (!item || item.type !== 'skill') return null;
  const mapped = SKILL_GITHUB_PATHS[item.id];
  const repo = mapped?.repo || repoFromItem(item);
  if (!repo) return null;
  const explicit = Boolean(mapped) || typeof item.githubPath === 'string';
  const path = mapped ? mapped.path : String(item.githubPath || '');
  return {
    repo,
    path: path.replace(/^\/+|\/+$/g, ''),
    ref: 'HEAD',
    explicit,
    sourceUrl: path
      ? `https://github.com/${repo}/tree/HEAD/${path}`
      : `https://github.com/${repo}`
  };
}
