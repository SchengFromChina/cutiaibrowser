import fs from 'node:fs';
import path from 'node:path';
import { DECKS_DIR, RESEARCH_DIR, VERSION } from './paths.js';
import { addDeck, addResearch, getProvider, getSettings, getStudioDir } from './store.js';
import { completeText } from './agent.js';
import { buildToolset } from './tools.js';
import { extractJson, safeName, shortId, truncate, now, sleep } from './util.js';

const ACCENTS = {
  minimal: '#ff3366',
  signal: '#ff3366',
  editorial: '#ffcc00',
  data: '#00d4aa'
};

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ----------------------------------- PPT ---------------------------------- */

export async function generateDeck({ topic, audience = '', slideCount = 8, style = 'minimal', providerId, model, emit = () => {}, signal }) {
  const cleanTopic = String(topic || '').trim();
  if (!cleanTopic) throw new Error('请填写演示主题');
  const count = Math.min(16, Math.max(5, Number(slideCount) || 8));
  const settings = getSettings();
  const { provider, model: resolvedModel } = getProvider(providerId, model);
  const usedModel = model || resolvedModel;

  emit('progress', { step: 'brief', label: '理解主题与听众', status: 'running' });
  await sleep(180);
  emit('progress', { step: 'brief', label: '理解主题与听众', status: 'done', detail: cleanTopic });

  let deckData;
  if (provider.type === 'demo') {
    emit('progress', { step: 'story', label: '搭建故事线', status: 'running' });
    await sleep(500);
    deckData = demoSlides(cleanTopic, audience, count);
    emit('progress', { step: 'story', label: '搭建故事线', status: 'done', detail: `${count} 页结构` });
    emit('progress', { step: 'design', label: '排版与视觉', status: 'running' });
    await sleep(400);
    emit('progress', { step: 'design', label: '排版与视觉', status: 'done', detail: '极简黑白版式' });
  } else {
    emit('progress', { step: 'story', label: '搭建故事线', status: 'running' });
    const system = [
      '你是一位资深演示设计师与叙事顾问。你的任务是输出一份可直接排版的演示文稿结构。',
      '硬性要求：只输出严格 JSON，不要 Markdown 代码块，不要解释。',
      '语言与用户一致。每一页只表达一个观点，标题写成完整判断句，不要写成名词短语。',
      '要点具体、有信息量，避免「重要性」「背景介绍」这类空标题。',
      'schema:',
      '{"title":"演示标题","subtitle":"一句话副标题","slides":[{"kicker":"小标签","title":"完整判断句","bullets":["要点1","要点2"],"stat":"可选的关键数字或短句","notes":"讲稿备注"}]}',
      `除封面外生成 ${count - 1} 页内容，共 ${count} 页。`
    ].join('\n');
    const user = `主题：${cleanTopic}\n听众：${audience || '未指定'}\n视觉方向：${style}\n页数：${count}\n请给出结构紧凑、有论证推进的完整演示。`;
    const result = await completeText({
      providerId: provider.id,
      model: usedModel,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      temperature: 0.6,
      json: true,
      maxTokens: 4000,
      signal,
      kind: 'ppt'
    });
    deckData = extractJson(result.content);
    if (!deckData || !Array.isArray(deckData.slides) || !deckData.slides.length) {
      throw new Error('模型返回的演示结构无法解析，请重试或换一个模型');
    }
    deckData.slides = deckData.slides.slice(0, count - 1).map((s) => ({
      kicker: String(s.kicker || ''),
      title: String(s.title || '未命名页面'),
      bullets: (Array.isArray(s.bullets) ? s.bullets : []).map(String).slice(0, 5),
      stat: s.stat ? String(s.stat) : '',
      notes: String(s.notes || '')
    }));
    emit('progress', { step: 'story', label: '搭建故事线', status: 'done', detail: `${deckData.slides.length + 1} 页` });
    emit('progress', { step: 'design', label: '排版与视觉', status: 'running' });
    await sleep(250);
    emit('progress', { step: 'design', label: '排版与视觉', status: 'done', detail: 'Cuti 极简版式' });
  }

  const id = `deck-${shortId()}`;
  const title = deckData.title || cleanTopic;
  const html = renderDeckHtml({
    id,
    title,
    subtitle: deckData.subtitle || cleanTopic,
    slides: deckData.slides,
    style,
    demo: provider.type === 'demo'
  });
  fs.mkdirSync(DECKS_DIR, { recursive: true });
  fs.writeFileSync(path.join(DECKS_DIR, `${id}.html`), html, 'utf8');
  try {
    const studioDecks = path.join(getStudioDir(), 'decks');
    fs.mkdirSync(studioDecks, { recursive: true });
    fs.writeFileSync(path.join(studioDecks, `${id}.html`), html, 'utf8');
  } catch { /* workspace copy is best effort */ }
  const deck = {
    id,
    title,
    subtitle: deckData.subtitle || '',
    topic: cleanTopic,
    style,
    slideCount: deckData.slides.length + 1,
    provider: provider.name,
    model: provider.type === 'demo' ? 'cuti-demo' : usedModel,
    demo: provider.type === 'demo',
    createdAt: now()
  };
  addDeck(deck);
  emit('progress', { step: 'file', label: '导出可播放文件', status: 'done', detail: `Studio / decks / ${id}.html` });
  return deck;
}

function demoSlides(topic, audience, count) {
  const short = truncate(topic, 30, '');
  const slides = [
    {
      kicker: 'CONTEXT',
      title: `关于「${short}」，真正的问题不是资源，而是判断`,
      bullets: ['信息很多，但可验证的结论很少', '行动很快，但方向没有对齐', '局部最优正在拖慢整体'],
      notes: `开场先建立冲突：关于${short}，团队并不缺信息，缺的是一个可执行的判断。`
    },
    {
      kicker: 'THESIS',
      title: '先定义一个足够小的胜负手',
      bullets: ['把目标压缩成一句可检验的假设', '用一个指标判断是否继续投入', '在两周内拿到第一轮证据'],
      stat: '1 个判断 · 2 周验证',
      notes: '不要把提案写成愿望清单。先给出可被证伪的假设。'
    },
    {
      kicker: 'EVIDENCE',
      title: '证据要能改变决策，而不是装饰结论',
      bullets: ['优先一手数据与真实用户行为', '区分相关性与因果关系', '为反方观点留出位置'],
      notes: '这一页讲方法：我们如何知道自己是错的。'
    },
    {
      kicker: 'PLAN',
      title: '用三步完成从试探到规模化的跨越',
      bullets: ['第 1 步：最小闭环，验证需求', '第 2 步：固化流程，测量成本', '第 3 步：复制到第二个场景'],
      notes: '每一步都要有退出条件，而不是默认继续。'
    },
    {
      kicker: 'TRADE-OFF',
      title: '最贵的不是试错，而是无法停止的试错',
      bullets: ['明确不做什么', '设置预算与时间上限', '提前写下停止条件'],
      stat: 'STOP RULE',
      notes: '主动讨论失败条件，会显著提高提案的可信度。'
    },
    {
      kicker: 'NEXT',
      title: `下一步：给「${short}」一个可执行的最小实验`,
      bullets: ['确定负责人和截止时间', '今天就能开始的第一步', '两周后复盘：继续、调整或停止'],
      notes: '结尾不要重复总结，给行动。'
    }
  ];
  const target = Math.max(4, Math.min(count - 1, 10));
  const filled = [];
  while (filled.length < target) {
    filled.push(slides[filled.length % slides.length]);
    if (filled.length >= target) break;
  }
  return {
    title: short,
    subtitle: audience ? `面向 ${truncate(audience, 24, '')} 的判断与行动提案` : '一份从判断到行动的最小提案',
    slides: filled
  };
}

export function renderDeckHtml({ id, title, subtitle, slides, style = 'minimal', demo = false }) {
  const accent = ACCENTS[style] || ACCENTS.minimal;
  const slidesHtml = slides.map((slide, index) => {
    const cover = index === 0;
    const layout = cover ? 'cover' : (index % 4 === 0 ? 'inverted' : (slide.stat ? 'statement' : 'standard'));
    const bullets = (slide.bullets || []).map((b) => `<li>${esc(b)}</li>`).join('');
    return `<section class="slide ${layout}" data-index="${index + 1}">
  <div class="slide-top"><span class="brand">Cuti</span><span class="kicker">${esc(slide.kicker || `SECTION ${String(index).padStart(2, '0')}`)}</span></div>
  ${cover ? '<div class="cover-rule"></div>' : ''}
  <div class="slide-body">
    ${slide.stat ? `<div class="stat">${esc(slide.stat)}</div>` : ''}
    <h2>${esc(slide.title)}</h2>
    ${bullets ? `<ul>${bullets}</ul>` : ''}
  </div>
  <div class="slide-foot"><span>${esc(title)}</span><span>${String(index + 2).padStart(2, '0')} / ${String(slides.length + 1).padStart(2, '0')}</span></div>
  ${slide.notes ? `<aside class="notes">${esc(slide.notes)}</aside>` : ''}
</section>`;
  }).join('\n');

  const coverSlide = `<section class="slide cover" data-index="0">
  <div class="slide-top"><span class="brand">Cuti</span><span class="kicker">PRESENTATION · ${new Date().getFullYear()}</span></div>
  <div class="cover-rule"></div>
  <div class="slide-body">
    <h1>${esc(title)}</h1>
    <p class="subtitle">${esc(subtitle || '')}</p>
  </div>
  <div class="slide-foot"><span>${demo ? 'DEMO DECK · 接入模型后可生成专属内容' : 'MADE WITH CUTI STUDIO'}</span><span>01 / ${String(slides.length + 1).padStart(2, '0')}</span></div>
</section>`;

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Cuti Deck</title>
<style>
  :root { --ink:#000; --paper:#fff; --accent:${accent}; --mint:#00d4aa; }
  * { box-sizing: border-box; }
  html, body { margin:0; height:100%; background:#fff; color:#000; font-family: Inter, "Segoe UI", system-ui, sans-serif; }
  body { overflow:hidden; }
  .stage { position:fixed; inset:0; display:grid; place-items:center; padding:28px; }
  .deck { position:relative; width:min(94vw, 1240px); aspect-ratio:16/9; border:2px solid #000; background:#fff; overflow:hidden; }
  .slide { position:absolute; inset:0; display:none; flex-direction:column; padding:44px 56px 34px; background:#fff; }
  .slide.active { display:flex; }
  .slide-top { display:flex; justify-content:space-between; align-items:center; font-size:11px; font-weight:700; letter-spacing:.18em; text-transform:uppercase; }
  .brand { font-size:20px; font-weight:900; letter-spacing:-.04em; text-transform:none; }
  .slide-body { flex:1; display:flex; flex-direction:column; justify-content:center; max-width:88%; }
  .slide h2 { font-size:clamp(28px, 3.2vw, 46px); line-height:1.1; letter-spacing:-.02em; font-weight:900; margin:0 0 26px; }
  .slide h1 { font-size:clamp(40px, 5.7vw, 82px); line-height:1.02; letter-spacing:-.04em; font-weight:900; margin:0; }
  .subtitle { font-size:clamp(14px, 1.5vw, 19px); line-height:1.5; margin-top:24px; max-width:70%; }
  .slide ul { margin:0; padding:0; list-style:none; display:grid; gap:13px; }
  .slide li { position:relative; padding-left:24px; font-size:clamp(14px, 1.55vw, 19px); line-height:1.5; }
  .slide li::before { content:""; position:absolute; left:0; top:.62em; width:11px; height:11px; background:var(--accent); }
  .slide.inverted { background:#000; color:#fff; }
  .slide.inverted li::before { background:var(--accent); }
  .slide.cover { background:#000; color:#fff; }
  .slide.cover .brand { color:#fff; }
  .slide.cover p { color:#fff; }
  .slide.cover h1 { max-width:92%; }
  .cover-rule { width:120px; height:8px; background:var(--accent); margin-top:22px; }
  .slide.cover .cover-rule { margin:26px 0; }
  .stat { display:inline-block; align-self:flex-start; background:var(--accent); color:#fff; font-size:12px; font-weight:700; letter-spacing:.12em; padding:7px 12px; margin-bottom:20px; }
  .slide.statement .stat { background:#000; color:#fff; }
  .slide.inverted .stat { background:var(--accent); color:#fff; }
  .slide-foot { display:flex; justify-content:space-between; font-size:10px; font-weight:700; letter-spacing:.13em; text-transform:uppercase; border-top:1px solid currentColor; padding-top:12px; margin-top:10px; opacity:.9; }
  .notes { display:none; position:absolute; left:0; right:0; bottom:0; background:#000; color:#fff; padding:14px 24px; font-size:12px; line-height:1.5; }
  body.show-notes .slide.active .notes { display:block; }
  .hud { position:fixed; left:50%; bottom:16px; transform:translateX(-50%); display:flex; align-items:center; gap:14px; background:#fff; border:2px solid #000; padding:8px 10px; z-index:10; }
  .hud button { width:34px; height:30px; border:0; background:#000; color:#fff; cursor:pointer; font-size:15px; }
  .hud button:hover { background:#fff; color:#000; outline:2px solid #000; }
  .hud button:active { background:#ff3366; color:#fff; outline-color:#ff3366; }
  .counter { font-size:11px; font-weight:700; letter-spacing:.12em; min-width:64px; text-align:center; }
  .progress { position:fixed; left:0; right:0; bottom:0; height:4px; background:#eee; z-index:11; }
  .progress > i { display:block; height:100%; background:${accent}; width:0; transition: width 180ms linear; }
  .hint { position:fixed; right:16px; bottom:20px; font-size:10px; letter-spacing:.1em; color:#000; opacity:.6; }
  @media (max-width: 560px) {
    .stage { padding:8px; }
    .deck { width:100vw; height:100vh; aspect-ratio:auto; border:0; }
    .slide { padding:28px 24px; }
    .slide-body { max-width:100%; }
    .slide h2 { font-size:26px; }
    .slide li { font-size:14px; }
    .hint { display:none; }
  }
  @media print {
    body { overflow:visible; background:#fff; }
    .stage { position:static; display:block; padding:0; }
    .deck { width:100%; height:auto; aspect-ratio:auto; border:0; }
    .slide { position:relative; display:flex !important; width:100%; height:100vh; page-break-after:always; }
    .hud, .progress, .hint { display:none; }
  }
  @media (prefers-reduced-motion: reduce) { .progress > i { transition:none; } }
</style>
</head>
<body>
<div class="stage">
  <main class="deck" id="deck">
    ${coverSlide}
    ${slidesHtml}
  </main>
</div>
<div class="hud">
  <button id="prev" aria-label="上一页">←</button>
  <span class="counter" id="counter">01 / ${String(slides.length + 1).padStart(2, '0')}</span>
  <button id="next" aria-label="下一页">→</button>
</div>
<div class="progress"><i id="bar"></i></div>
<div class="hint">← → 翻页 · N 讲稿 · P 打印</div>
<script>
  (() => {
    const slides = [...document.querySelectorAll('.slide')];
    const counter = document.getElementById('counter');
    const bar = document.getElementById('bar');
    let index = 0;
    const render = () => {
      slides.forEach((s, i) => s.classList.toggle('active', i === index));
      counter.textContent = String(index + 1).padStart(2, '0') + ' / ' + String(slides.length).padStart(2, '0');
      bar.style.width = ((index + 1) / slides.length * 100) + '%';
      history.replaceState(null, '', '#' + (index + 1));
    };
    const go = (delta) => { index = Math.max(0, Math.min(slides.length - 1, index + delta)); render(); };
    document.getElementById('prev').onclick = () => go(-1);
    document.getElementById('next').onclick = () => go(1);
    addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); go(1); }
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(-1); }
      if (e.key.toLowerCase() === 'n') document.body.classList.toggle('show-notes');
      if (e.key.toLowerCase() === 'p') { e.preventDefault(); print(); }
    });
    const initial = Number(location.hash.slice(1));
    if (initial >= 1 && initial <= slides.length) index = initial - 1;
    render();
  })();
</script>
</body>
</html>`;
}

/* --------------------------------- research -------------------------------- */

export async function generateResearch({ query, depth = 'standard', providerId, model, emit = () => {}, signal }) {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) throw new Error('请填写研究问题');
  const effort = ['quick', 'standard', 'deep'].includes(depth) ? depth : 'standard';
  const provider = getProvider(providerId, model).provider;
  const { model: resolvedModel } = getProvider(providerId, model);
  const usedModel = model || resolvedModel;
  const id = `res-${shortId()}`;
  const startedAt = now();
  const sources = [];
  const seen = new Set();
  const searchNotes = [];

  emit('progress', { step: 'plan', label: '拆解研究问题', status: 'running' });
  let plan = null;

  if (provider.type === 'demo') {
    await sleep(600);
    plan = {
      title: cleanQuery,
      questions: [
        `「${cleanQuery}」的核心问题与边界是什么？`,
        '目前有哪些主流观点与证据？',
        '反方观点与最大不确定性在哪里？',
        '对实际决策意味着什么？'
      ]
    };
    emit('progress', { step: 'plan', label: '拆解研究问题', status: 'done', detail: `${plan.questions.length} 个子问题` });
    emit('progress', { step: 'search', label: '检索来源', status: 'running' });
    await sleep(500);
    emit('progress', { step: 'search', label: '检索来源', status: 'done', detail: '演示模式未访问网络' });
    emit('progress', { step: 'synthesize', label: '交叉验证与写作', status: 'running' });
    await sleep(500);
    const report = demoResearchReport(cleanQuery, effort);
    emit('progress', { step: 'synthesize', label: '交叉验证与写作', status: 'done' });
    const saved = saveResearch({ id, query: cleanQuery, title: plan.title, report, sources: [], effort, provider, model: 'cuti-demo', demo: true, startedAt });
    emit('progress', { step: 'file', label: '保存报告', status: 'done', detail: `Studio / research / ${saved.file}` });
    return saved;
  }

  const planResult = await completeText({
    providerId: provider.id,
    model: usedModel,
    messages: [
      {
        role: 'system',
        content: '你是严谨的研究规划师。只输出 JSON：{"title":"报告标题","questions":["子问题1","子问题2"],"angle":"一句话说明研究边界"}。拆出 3–6 个可检索、互不重复的子问题。'
      },
      { role: 'user', content: `研究问题：${cleanQuery}\n深度：${effort}` }
    ],
    temperature: 0.3,
    json: true,
    maxTokens: 1200,
    signal,
    kind: 'research-plan'
  });
  plan = extractJson(planResult.content);
  if (!plan?.questions?.length) {
    plan = { title: cleanQuery, questions: [cleanQuery] };
  }
  plan.questions = plan.questions.slice(0, effort === 'deep' ? 6 : effort === 'quick' ? 3 : 4).map(String);
  emit('progress', { step: 'plan', label: '拆解研究问题', status: 'done', detail: `${plan.questions.length} 个子问题` });

  const toolset = await buildToolset({
    pluginIds: ['web-search', 'web-reader', 'academic-search'],
    mcpServers: [],
    conversationId: '',
    workspaceDir: process.cwd()
  });

  emit('progress', { step: 'search', label: '检索来源', status: 'running' });
  let searchIndex = 0;
  for (const question of plan.questions) {
    if (signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    searchIndex += 1;
    emit('progress', {
      step: 'search',
      label: '检索来源',
      status: 'running',
      detail: `${searchIndex}/${plan.questions.length} · ${truncate(question, 40)}`
    });
    try {
      const result = await toolset.execute('web_search', { query: question, count: 4 });
      searchNotes.push(`## 子问题：${question}\n${truncate(result, 5000)}`);
      const matches = String(result).matchAll(/^\s*\d+\.\s*(.+)\n\s+(https?:\/\/\S+)/gm);
      for (const match of matches) {
        const url = match[2];
        if (seen.has(url)) continue;
        seen.add(url);
        sources.push({ title: match[1].trim(), url });
      }
    } catch (err) {
      searchNotes.push(`## 子问题：${question}\n检索失败：${err.message}`);
    }
  }
  emit('progress', {
    step: 'search',
    label: '检索来源',
    status: 'done',
    detail: sources.length ? `${sources.length} 个独立来源` : '检索不可用，将基于模型知识并标注'
  });

  emit('progress', { step: 'synthesize', label: '交叉验证与写作', status: 'running' });
  const sourceList = sources.map((s, i) => `[${i + 1}] ${s.title} — ${s.url}`).join('\n') || '（本次检索没有获得可用来源，请明确标注证据不足）';
  const final = await completeText({
    providerId: provider.id,
    model: usedModel,
    messages: [
      {
        role: 'system',
        content: [
          '你是 Cuti 深度研究员。写一份中文研究报告。',
          '要求：结论先行；区分事实、推断与观点；对冲突证据明确说明；每个关键结论用 [n] 引用来源；不确定的地方直说。',
          '不要编造来源，只能使用给定来源列表中的编号。',
          '结构：# 标题 / 执行摘要 / 关键发现 / 证据与讨论 / 反方观点与局限 / 行动建议 / 来源。',
          '使用 Markdown，避免空话。报告长度 1200–2500 字。'
        ].join('\n')
      },
      {
        role: 'user',
        content: [
          `研究问题：${cleanQuery}`,
          `研究边界：${plan.angle || '未指定'}`,
          `子问题：\n${plan.questions.map((q, i) => `${i + 1}. ${q}`).join('\n')}`,
          '',
          '检索记录：',
          ...searchNotes,
          '',
          '可用来源：',
          sourceList
        ].join('\n').slice(0, 60000)
      }
    ],
    temperature: 0.4,
    maxTokens: 6000,
    signal,
    kind: 'research'
  });
  const report = final.content.trim();
  emit('progress', { step: 'synthesize', label: '交叉验证与写作', status: 'done' });
  const saved = saveResearch({
    id,
    query: cleanQuery,
    title: plan.title || cleanQuery,
    report,
    sources,
    effort,
    provider,
    model: usedModel,
    demo: false,
    startedAt
  });
  emit('progress', { step: 'file', label: '保存报告', status: 'done', detail: `research/${saved.file}` });
  return saved;
}

function saveResearch({ id, query, title, report, sources, effort, provider, model, demo, startedAt }) {
  const full = `# ${title}\n\n> 由 Cuti 深度研究生成 · ${new Date().toLocaleString('zh-CN', { hour12: false })}\n\n${report}\n`;
  const file = `${id}-${safeName(query).slice(0, 30)}.md`;
  fs.mkdirSync(RESEARCH_DIR, { recursive: true });
  fs.writeFileSync(path.join(RESEARCH_DIR, file), full, 'utf8');
  try {
    const studioResearch = path.join(getStudioDir(), 'research');
    fs.mkdirSync(studioResearch, { recursive: true });
    fs.writeFileSync(path.join(studioResearch, file), full, 'utf8');
  } catch { /* workspace copy is best effort */ }
  return addResearch({
    id,
    query,
    title,
    file,
    wordCount: full.length,
    sources,
    effort,
    provider: provider.name,
    model,
    demo,
    createdAt: startedAt || now()
  });
}

function demoResearchReport(query, effort) {
  return `## 执行摘要

这是 Cuti 演示引擎生成的研究报告**结构示例**。演示模式没有访问网络，因此下面不包含真实数据或真实来源；接入模型并联网后，同一流程会自动检索、交叉验证并写出带引用的完整报告。

围绕「${query}」，可以把问题拆成三个判断层：**事实层**（现状与规模）、**机制层**（为什么会这样）、**行动层**（接下来做什么）。多数讨论失败，不是因为缺少观点，而是因为把三层混在一起。

## 关键发现

1. **先定义边界，再谈结论。** 「${query}」在不同语境下可能指完全不同的问题，报告必须先约定对象、时间范围与评价标准。
2. **证据质量比数量重要。** 一手数据、官方文档和同行评议论文应优先于媒体转述；同一来源被多次引用不构成独立验证。
3. **反方观点是结论的一部分。** 如果报告无法说明什么证据会推翻自己，它更像一份倡议书，而不是研究。

## 证据与讨论

在 ${effort === 'quick' ? '快速' : effort === 'deep' ? '深度' : '标准'} 模式下，Cuti 会为每个子问题执行独立检索，记录来源，并在写作前检查冲突。本次演示没有可引用的真实来源，所以不展示具体数字。

| 判断层 | 需要回答的问题 | 常见错误 |
| --- | --- | --- |
| 事实层 | 现状、规模、趋势是什么？ | 用单一案例代表整体 |
| 机制层 | 哪些因素真正驱动结果？ | 把相关关系当作因果 |
| 行动层 | 在什么条件下应该做什么？ | 给出无法执行的建议 |

## 反方观点与局限

- 检索结果可能受搜索引擎排序与语言偏差影响。
- 快速模式只覆盖较少子问题，不适合高 stakes 决策。
- 报告中的推断必须与事实分开阅读；引用编号需要回到原文核对。

## 行动建议

1. 把「${query}」改写为一个可证伪的判断，并写下验证标准。
2. 用一手来源补齐事实层；没有来源的数字不进入结论。
3. 为决策设置退出条件，而不是只写成功路径。

## 来源

> 演示模式未联网。这里不列出虚构来源。接入真实模型后，报告会自动附上检索到的标题、链接与引用编号。`;
}

/* ---------------------------------- images --------------------------------- */

export { VERSION };
