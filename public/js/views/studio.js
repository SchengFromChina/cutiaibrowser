import { api, streamSSE } from '../api.js';
import { icon } from '../icons.js';
import { renderMarkdown } from '../markdown.js';
import { state } from '../state.js';
import {
  esc, toast, fmtDate, fmtNumber, fmtBytes, openModal, confirmDialog, promptDialog,
  hero, emptyState, badge, modelSelectHtml, loadingLine, debounce
} from '../ui.js';

function crumbs(label) {
  return `<div class="crumbs"><span>Cuti</span><span class="sep">/</span><span class="current">${esc(label)}</span></div>`;
}

function activeProvider() {
  return state.settings.providers.find((p) => p.id === state.settings.activeProviderId) || state.settings.providers[0];
}

function parseModelValue(value) {
  const index = String(value || '').indexOf('|');
  if (index < 0) return { providerId: value, model: '' };
  return { providerId: value.slice(0, index), model: value.slice(index + 1) };
}

/* ==========================================================================
   PPT
   ========================================================================== */

export async function mountPpt(ctx) {
  ctx.setTopbar({ left: crumbs('PPT') });
  const provider = activeProvider();
  let decks = [];
  let current = null;
  let generating = false;
  let destroyed = false;
  let controller = null;

  ctx.view.innerHTML = `<div class="page">
    ${hero({
      label: 'Cuti Studio',
      title: 'PPT',
      description: '先确定故事线，再生成可播放的演示文件。极简版式、键盘翻页、打印友好，全部保存在本机。',
      actions: `<button class="btn btn-outline" id="open-studio">${icon('folder-open', 16)}演示文件夹</button>`,
      extra: `<div class="panel-hero-extra">${badge('故事线', 'outline')}${badge('演示大纲', 'outline')}${badge('数据叙事', 'mint')}${badge('讲稿', 'outline')}</div>`
    })}
    <div class="studio-layout">
      <form class="studio-form" id="ppt-form">
        <h2>生成一份新演示</h2>
        ${provider?.type === 'demo' ? `<div class="notice notice-black"><div><div class="notice-title">Demo Studio</div>演示引擎会生成一套极简版式示例。接入模型后，内容会围绕你的主题重新撰写。</div></div>` : ''}
        <label class="field"><span class="field-label">主题</span><textarea class="input" id="ppt-topic" rows="4" placeholder="例如：为什么本地优先的 AI 工具正在成为知识工作的默认形态"></textarea></label>
        <label class="field"><span class="field-label">听众（可选）</span><input class="input" id="ppt-audience" placeholder="例如：产品团队 / 投资人 / 学术评审" /></label>
        <div class="form-grid">
          <label class="field"><span class="field-label">页数</span>
            <select class="input" id="ppt-count"><option value="6">6 页</option><option value="8" selected>8 页</option><option value="10">10 页</option><option value="12">12 页</option></select>
          </label>
          <label class="field"><span class="field-label">视觉方向</span>
            <select class="input" id="ppt-style">
              <option value="minimal">极简黑白</option>
              <option value="signal">信号粉</option>
              <option value="editorial">编辑部黄</option>
              <option value="data">数据青</option>
            </select>
          </label>
        </div>
        <label class="field"><span class="field-label">模型</span>${modelSelectHtml('ppt-model', provider?.id, provider?.model)}</label>
        <div class="form-actions"><button class="btn btn-block" type="submit" id="ppt-generate">${icon('sparkles', 16)}生成演示</button></div>
        <div class="image-note">演示文件会保存到 Studio 工作区 decks/（同时在 data/decks 保留副本）。</div>
        <div id="ppt-progress"></div>
      </form>
      <div class="studio-preview">
        <div id="ppt-preview">${emptyState({ iconName: 'presentation', title: '还没有选择演示', text: '生成一份新的 PPT，或从历史里打开一份。' })}</div>
        <div class="section" style="margin-top:8px">
          <div class="section-head"><div><h2 class="section-title">历史</h2></div><span class="badge badge-outline" id="deck-count">0</span></div>
          <div class="deck-list" id="deck-list">${loadingLine('读取演示')}</div>
        </div>
      </div>
    </div>
  </div>`;

  document.getElementById('open-studio')?.addEventListener('click', async () => {
    try { await api('/api/workspaces/_studio/open', { method: 'POST' }); } catch (err) { toast(err.message, { type: 'error' }); }
  });

  document.getElementById('ppt-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (generating) return;
    const topic = document.getElementById('ppt-topic').value.trim();
    if (!topic) { toast('请填写演示主题', { type: 'error' }); document.getElementById('ppt-topic').focus(); return; }
    const modelValue = parseModelValue(document.getElementById('ppt-model').value);
    generating = true;
    controller = new AbortController();
    const btn = document.getElementById('ppt-generate');
    btn.disabled = true;
    btn.innerHTML = `<span class="loading-square" style="background:#fff"></span>生成中`;
    renderProgress([], null);
    try {
      const progressRoot = document.getElementById('ppt-progress');
      progressRoot.innerHTML = `<div class="progress-list" id="ppt-progress-list"></div>`;
      const steps = new Map();
      const setStep = (step, status, detail = '') => {
        const existing = steps.get(step) || { step, label: step, status: 'pending', detail: '' };
        steps.set(step, { ...existing, ...(status ? { status } : {}), ...(detail ? { detail } : {}) });
        return [...steps.values()];
      };
      await streamSSE('/api/studio/ppt', {
        topic,
        audience: document.getElementById('ppt-audience').value.trim(),
        slideCount: Number(document.getElementById('ppt-count').value),
        style: document.getElementById('ppt-style').value,
        providerId: modelValue.providerId,
        model: modelValue.model
      }, {
        signal: controller.signal,
        onEvent: (event, data) => {
          if (destroyed) return;
          if (event === 'progress') {
            const list = setStep(data.step, data.status, data.detail);
            document.getElementById('ppt-progress-list').innerHTML = progressItems(list);
          } else if (event === 'done') {
            current = data.deck;
            decks = [data.deck, ...decks.filter((d) => d.id !== data.deck.id)];
            renderDeckList();
            renderPreview();
            toast('演示已生成', { type: 'success' });
          } else if (event === 'error') {
            document.getElementById('ppt-progress').insertAdjacentHTML('beforeend', `<div class="notice notice-ochre mt-8"><div>${esc(data.message)}</div></div>`);
          }
        }
      });
    } catch (err) {
      if (err.name !== 'AbortError' && !destroyed) toast(err.message, { type: 'error' });
    } finally {
      generating = false;
      if (!destroyed) {
        btn.disabled = false;
        btn.innerHTML = `${icon('sparkles', 16)}生成演示`;
      }
    }
  });

  function renderProgress(list) {
    const root = document.getElementById('ppt-progress');
    if (!root) return;
    root.innerHTML = list?.length ? `<div class="progress-list mt-8">${progressItems(list)}</div>` : '';
  }

  function renderDeckList() {
    const root = document.getElementById('deck-list');
    if (!root) return;
    document.getElementById('deck-count').textContent = String(decks.length);
    if (!decks.length) {
      root.innerHTML = `<div class="deck-item"><div class="deck-item-main"><div class="deck-item-title">还没有演示</div><div class="deck-item-meta">从左侧生成第一份</div></div></div>`;
      return;
    }
    root.innerHTML = decks.map((deck) => `<div class="deck-item ${current?.id === deck.id ? 'active' : ''}">
      <button class="icon-btn" data-deck-open="${esc(deck.id)}" title="预览">${icon('presentation', 16)}</button>
      <div class="deck-item-main">
        <div class="deck-item-title">${esc(deck.title)}</div>
        <div class="deck-item-meta">${deck.slideCount} 页 · ${esc(deck.model || '')} · ${esc(fmtDate(deck.createdAt))}${deck.demo ? ' · demo' : ''}</div>
      </div>
      <button class="icon-btn" data-deck-del="${esc(deck.id)}" title="删除" aria-label="删除">${icon('trash', 15)}</button>
    </div>`).join('');
    root.querySelectorAll('[data-deck-open]').forEach((btn) => btn.addEventListener('click', () => {
      current = decks.find((d) => d.id === btn.dataset.deckOpen);
      renderPreview();
      renderDeckList();
    }));
    root.querySelectorAll('[data-deck-del]').forEach((btn) => btn.addEventListener('click', async () => {
      const deck = decks.find((d) => d.id === btn.dataset.deckDel);
      if (!deck) return;
      const ok = await confirmDialog({ title: `删除「${deck.title}」`, message: '演示文件会从本机删除。', confirmLabel: '删除', danger: true });
      if (!ok) return;
      try {
        await api(`/api/decks/${deck.id}`, { method: 'DELETE' });
        decks = decks.filter((d) => d.id !== deck.id);
        if (current?.id === deck.id) { current = null; renderPreview(); }
        renderDeckList();
      } catch (err) { toast(err.message, { type: 'error' }); }
    }));
  }

  function renderPreview() {
    const root = document.getElementById('ppt-preview');
    if (!root) return;
    if (!current) {
      root.innerHTML = emptyState({ iconName: 'presentation', title: '还没有选择演示', text: '生成一份新的 PPT，或从历史里打开一份。' });
      return;
    }
    root.innerHTML = `<div class="preview-frame">
      <iframe src="/api/decks/${esc(current.id)}" title="${esc(current.title)}" loading="lazy"></iframe>
      <div class="preview-bar">
        <div>
          <div class="deck-item-title">${esc(current.title)}</div>
          <div class="preview-meta">${current.slideCount} 页 · ${esc(current.style || 'minimal')} · ${esc(current.provider || '')}</div>
        </div>
        <div class="preview-actions">
          <a class="btn btn-outline btn-sm" href="/api/decks/${esc(current.id)}" target="_blank" rel="noopener">${icon('external', 14)}新窗口</a>
          <a class="btn btn-outline btn-sm" href="/api/decks/${esc(current.id)}?download=1">${icon('download', 14)}下载</a>
        </div>
      </div>
    </div>`;
  }

  async function loadDecks() {
    try {
      const data = await api('/api/decks');
      decks = data.items || [];
      current = decks[0] || null;
      renderDeckList();
      renderPreview();
    } catch (err) {
      document.getElementById('deck-list').innerHTML = `<div class="notice notice-ochre"><div>${esc(err.message)}</div></div>`;
    }
  }
  await loadDecks();
  return () => {
    destroyed = true;
    try { controller?.abort(); } catch { /* noop */ }
  };
}

function progressItems(list) {
  return list.map((item) => `<div class="progress-item ${item.status || 'pending'}">
    <span class="progress-mark">${item.status === 'done' ? '✓' : item.status === 'error' ? '!' : item.status === 'running' ? '' : '·'}</span>
    <div><div class="progress-label">${esc(item.label || item.step)}</div>${item.detail ? `<div class="progress-detail">${esc(item.detail)}</div>` : ''}</div>
  </div>`).join('');
}

/* ==========================================================================
   Deep research
   ========================================================================== */

export async function mountResearch(ctx) {
  ctx.setTopbar({ left: crumbs('深度研究') });
  const provider = activeProvider();
  let reports = [];
  let current = null;
  let currentContent = '';
  let generating = false;
  let destroyed = false;
  let controller = null;

  ctx.view.innerHTML = `<div class="page">
    ${hero({
      label: 'Deep research',
      title: '深度研究',
      description: '把一个问题拆成子问题，检索来源、交叉验证，最后写出带引用的报告。报告与工作区文件都保存在本机。',
      actions: `<button class="btn btn-outline" id="open-research-folder">${icon('folder-open', 16)}报告文件夹</button>`,
      extra: `<div class="panel-hero-extra">${badge('研究设计', 'outline')}${badge('文献综述', 'outline')}${badge('统计审查', 'mint')}${badge('引用核对', 'outline')}</div>`
    })}
    <div class="studio-layout">
      <div>
        <form class="studio-form" id="research-form">
          <h2>发起一次研究</h2>
          ${provider?.type === 'demo' ? `<div class="notice notice-black"><div><div class="notice-title">Demo Research</div>演示引擎会生成一份结构示例，不联网、不伪造引用。接入模型后会真实检索来源。</div></div>` : ''}
          <label class="field"><span class="field-label">研究问题</span><textarea class="input" id="research-query" rows="5" placeholder="写一个有边界的问题，例如：2025 年之后，本地优先 AI 工具在知识工作中的真实采用障碍是什么？"></textarea></label>
          <div class="field"><span class="field-label">研究深度</span>
            <div class="segmented" id="research-depth">
              <button type="button" data-depth="quick">快速 · 3 个子问题</button>
              <button type="button" class="active" data-depth="standard">标准 · 4 个</button>
              <button type="button" data-depth="deep">深度 · 6 个</button>
            </div>
          </div>
          <label class="field"><span class="field-label">模型</span>${modelSelectHtml('research-model', provider?.id, provider?.model)}</label>
          <div class="form-actions"><button class="btn btn-block" type="submit" id="research-generate">${icon('microscope', 16)}开始研究</button></div>
          <div class="image-note">标准模式通常需要 5–15 次检索与 1 次长文生成。</div>
          <div id="research-progress"></div>
        </form>
        <div class="section" style="margin-top:32px">
          <div class="section-head"><div><h2 class="section-title">历史报告</h2></div><span class="badge badge-outline" id="research-count">0</span></div>
          <div class="history-rail" id="research-list">${loadingLine('读取报告')}</div>
        </div>
      </div>
      <div class="studio-preview" id="research-preview">
        ${emptyState({ iconName: 'microscope', title: '等待研究问题', text: '左侧输入问题并开始，研究过程会显示在这里。' })}
      </div>
    </div>
  </div>`;

  let depth = 'standard';
  document.querySelectorAll('#research-depth button').forEach((btn) => btn.addEventListener('click', () => {
    depth = btn.dataset.depth;
    document.querySelectorAll('#research-depth button').forEach((b) => b.classList.toggle('active', b === btn));
  }));
  document.getElementById('open-research-folder')?.addEventListener('click', async () => {
    try { await api('/api/workspaces/_studio/open', { method: 'POST' }); } catch (err) { toast(err.message, { type: 'error' }); }
  });

  document.getElementById('research-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (generating) return;
    const query = document.getElementById('research-query').value.trim();
    if (!query) { toast('请填写研究问题', { type: 'error' }); document.getElementById('research-query').focus(); return; }
    const modelValue = parseModelValue(document.getElementById('research-model').value);
    generating = true;
    controller = new AbortController();
    const btn = document.getElementById('research-generate');
    btn.disabled = true;
    btn.innerHTML = `<span class="loading-square" style="background:#fff"></span>研究中`;
    const progressRoot = document.getElementById('research-progress');
    const steps = new Map();
    const initial = [
      { step: 'plan', label: '拆解研究问题', status: 'pending' },
      { step: 'search', label: '检索来源', status: 'pending' },
      { step: 'synthesize', label: '交叉验证与写作', status: 'pending' },
      { step: 'file', label: '保存报告', status: 'pending' }
    ];
    for (const step of initial) steps.set(step.step, step);
    progressRoot.innerHTML = `<div class="progress-list">${progressItems([...steps.values()])}</div>`;
    document.getElementById('research-preview').innerHTML = `<div class="flat-card">${loadingLine('研究进行中')}</div>`;
    try {
      await streamSSE('/api/studio/research', {
        query,
        depth,
        providerId: modelValue.providerId,
        model: modelValue.model
      }, {
        signal: controller.signal,
        onEvent: async (event, data) => {
          if (destroyed) return;
          if (event === 'progress') {
            const existing = steps.get(data.step) || { step: data.step, label: data.step, status: 'pending' };
            steps.set(data.step, { ...existing, label: data.label || existing.label, status: data.status || existing.status, detail: data.detail || existing.detail || '' });
            progressRoot.innerHTML = `<div class="progress-list">${progressItems([...steps.values()])}</div>`;
          } else if (event === 'done') {
            current = data.report;
            reports = [data.report, ...reports.filter((r) => r.id !== data.report.id)];
            renderResearchList();
            await loadReport(data.report.id);
            toast('研究报告已生成', { type: 'success' });
          } else if (event === 'error') {
            progressRoot.insertAdjacentHTML('beforeend', `<div class="notice notice-ochre mt-8"><div>${esc(data.message)}</div></div>`);
            document.getElementById('research-preview').innerHTML = `<div class="notice notice-ochre"><div><div class="notice-title">Research failed</div>${esc(data.message)}</div></div>`;
          }
        }
      });
    } catch (err) {
      if (err.name !== 'AbortError' && !destroyed) {
        toast(err.message, { type: 'error' });
        document.getElementById('research-preview').innerHTML = `<div class="notice notice-ochre"><div>${esc(err.message)}</div></div>`;
      }
    } finally {
      generating = false;
      if (!destroyed) {
        btn.disabled = false;
        btn.innerHTML = `${icon('microscope', 16)}开始研究`;
      }
    }
  });

  async function loadReport(id) {
    const data = await api(`/api/research/${id}`);
    current = data.item;
    currentContent = data.content || '';
    renderReport();
  }

  function renderReport() {
    const root = document.getElementById('research-preview');
    if (!root) return;
    if (!current) {
      root.innerHTML = emptyState({ iconName: 'microscope', title: '等待研究问题', text: '左侧输入问题并开始，研究过程会显示在这里。' });
      return;
    }
    const content = currentContent.replace(/^#\s+.*\n+/, '');
    root.innerHTML = `<article class="flat-card">
      <div class="eyebrow">Research report${current.demo ? ' · demo' : ''}</div>
      <h2 class="section-title" style="font-size:32px;margin-top:12px">${esc(current.title)}</h2>
      <div class="report-meta">
        ${badge(current.effort || 'standard', 'outline')}
        ${badge(current.demo ? '演示数据' : '已检索', current.demo ? 'yellow' : 'mint')}
        <span class="mini">${esc(current.model || '')} · ${esc(fmtDate(current.createdAt))} · ${fmtNumber(current.wordCount || currentContent.length)} 字符</span>
      </div>
      <div class="form-actions" style="margin-bottom:24px">
        <a class="btn btn-outline btn-sm" href="/api/research/${esc(current.id)}/raw?download=1">${icon('download', 14)}下载 Markdown</a>
        <button class="btn btn-ghost btn-sm" id="copy-report">${icon('copy', 14)}复制全文</button>
      </div>
      <div class="report">${renderMarkdown(content)}</div>
      ${current.sources?.length ? `<div class="sources-list">
        ${current.sources.map((source, index) => `<div class="source-row"><span class="source-index">[${index + 1}]</span><a href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">${esc(source.title)}</a></div>`).join('')}
      </div>` : `<div class="notice mt-24"><div>${current.demo ? '演示模式没有联网，因此没有真实来源。' : '本次研究没有获得可引用的来源；报告中的判断请自行核实。'}</div></div>`}
    </article>`;
    document.getElementById('copy-report')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(currentContent);
        toast('报告已复制', { type: 'success' });
      } catch { toast('复制失败', { type: 'error' }); }
    });
  }

  function renderResearchList() {
    const root = document.getElementById('research-list');
    if (!root) return;
    document.getElementById('research-count').textContent = String(reports.length);
    if (!reports.length) {
      root.innerHTML = `<div class="flat-card mini">还没有报告。完成一次研究后会显示在这里。</div>`;
      return;
    }
    root.innerHTML = reports.map((report) => `<button class="history-rail-item ${current?.id === report.id ? 'active' : ''}" data-report="${esc(report.id)}">
      <div class="history-rail-title">${esc(report.title)}</div>
      <div class="history-rail-meta">${esc(report.effort || '')} · ${esc(relativeShort(report.createdAt))}${report.demo ? ' · demo' : ''}</div>
    </button>`).join('');
    root.querySelectorAll('[data-report]').forEach((btn) => btn.addEventListener('click', async () => {
      try {
        await loadReport(btn.dataset.report);
        renderResearchList();
        document.getElementById('research-preview').scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (err) { toast(err.message, { type: 'error' }); }
    }));
  }

  async function loadReports() {
    try {
      const data = await api('/api/research');
      reports = data.items || [];
      renderResearchList();
      if (reports[0]) {
        current = reports[0];
        await loadReport(reports[0].id);
        renderResearchList();
      }
    } catch (err) {
      document.getElementById('research-list').innerHTML = `<div class="notice notice-ochre"><div>${esc(err.message)}</div></div>`;
    }
  }

  await loadReports();
  return () => {
    destroyed = true;
    try { controller?.abort(); } catch { /* noop */ }
  };
}

function relativeShort(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diff)) return '';
  const h = Math.floor(diff / 3600000);
  if (h < 1) return '刚刚';
  if (h < 24) return `${h} 小时前`;
  return `${Math.floor(h / 24)} 天前`;
}

/* ==========================================================================
   Documents
   ========================================================================== */

export async function mountDocs(ctx) {
  ctx.setTopbar({ left: crumbs('文档') });
  const scopeFromQuery = ctx.query.get('scope');
  let scope = scopeFromQuery || '_studio';
  let files = [];
  let current = { path: '', content: '', saved: '', dirty: false, size: 0 };
  let loadingDoc = false;
  let destroyed = false;
  let saveTimer = null;
  let previewMode = false;

  ctx.view.innerHTML = `<div class="page">
    ${hero({
      label: 'Markdown studio',
      title: '文档',
      description: '在对话工作区里直接写 Markdown。左侧选择文件，中间编辑，右侧预览；自动保存，随时下载。',
      actions: `<button class="btn btn-outline" id="open-doc-folder">${icon('folder-open', 16)}工作区</button>
        <button class="btn" id="new-doc">${icon('fileplus', 16)}新建文档</button>`
    })}
    <div class="docs-layout ${previewMode ? 'show-preview' : ''}" id="docs-layout">
      <aside class="doc-side">
        <div class="doc-side-head">
          <label class="field"><span class="field-label">工作区</span>
            <select class="input input-sm" id="doc-scope">${scopeOptions(scope)}</select>
          </label>
        </div>
        <div class="doc-list" id="doc-list">${loadingLine('读取文档')}</div>
        <div class="doc-status"><span id="doc-list-status">—</span><span>Markdown</span></div>
      </aside>
      <section class="doc-pane doc-editor-pane">
        <div class="doc-toolbar">
          <span class="doc-name" id="doc-name">未选择文档</span>
          <button class="icon-btn" data-insert="h1" title="一级标题">H1</button>
          <button class="icon-btn" data-insert="h2" title="二级标题">H2</button>
          <span class="sep"></span>
          <button class="icon-btn" data-insert="bold" title="加粗">${icon('bold', 15)}</button>
          <button class="icon-btn" data-insert="italic" title="斜体">${icon('italic', 15)}</button>
          <button class="icon-btn" data-insert="list" title="列表">${icon('list', 15)}</button>
          <button class="icon-btn" data-insert="quote" title="引用">${icon('quote', 15)}</button>
          <button class="icon-btn" data-insert="code" title="代码块">${icon('code', 15)}</button>
          <button class="icon-btn" data-insert="link" title="链接">${icon('link', 15)}</button>
          <span class="spacer"></span>
          <button class="icon-btn" id="toggle-preview" title="切换预览">${icon('eye', 15)}</button>
          <button class="icon-btn" id="save-doc" title="保存">${icon('save', 15)}</button>
        </div>
        <textarea class="doc-textarea" id="doc-editor" spellcheck="false" placeholder="选择或新建一个 Markdown 文档。"></textarea>
        <div class="doc-status"><span id="doc-meta">—</span><span id="doc-save-status">—</span></div>
      </section>
      <section class="doc-pane doc-preview-pane">
        <div class="doc-toolbar">
          <span class="label">预览</span>
          <span class="spacer"></span>
          <button class="icon-btn" id="close-preview" title="返回编辑">${icon('edit', 15)}</button>
        </div>
        <div class="doc-preview" id="doc-preview">
          ${emptyState({ iconName: 'file', title: '没有打开的文档', text: '在左侧选择一个 Markdown 文件。' })}
        </div>
      </section>
    </div>
  </div>`;

  const editor = document.getElementById('doc-editor');
  const preview = document.getElementById('doc-preview');
  const saveStatus = document.getElementById('doc-save-status');
  const meta = document.getElementById('doc-meta');
  const nameEl = document.getElementById('doc-name');
  const listEl = document.getElementById('doc-list');
  const scopeEl = document.getElementById('doc-scope');
  const layout = document.getElementById('docs-layout');

  scopeEl.addEventListener('change', async () => {
    await saveCurrent();
    scope = scopeEl.value;
    history.replaceState(null, '', `#/docs?scope=${encodeURIComponent(scope)}`);
    await loadFiles();
  });

  document.getElementById('new-doc')?.addEventListener('click', async () => {
    const name = await promptDialog({ title: '新建文档', label: '文件名', value: '未命名.md', placeholder: 'note.md', confirmLabel: '创建' });
    if (!name) return;
    const fileName = name.endsWith('.md') ? name : `${name}.md`;
    try {
      await api(`/api/workspaces/${encodeURIComponent(scope)}/file?path=${encodeURIComponent(fileName)}`, { method: 'PUT', body: { content: `# ${fileName.replace(/\.md$/i, '')}\n\n` } });
      await loadFiles(fileName);
      toast('文档已创建', { type: 'success' });
    } catch (err) { toast(err.message, { type: 'error' }); }
  });

  document.getElementById('open-doc-folder')?.addEventListener('click', async () => {
    try { await api(`/api/workspaces/${encodeURIComponent(scope)}/open`, { method: 'POST' }); } catch (err) { toast(err.message, { type: 'error' }); }
  });

  document.getElementById('save-doc')?.addEventListener('click', () => saveCurrent(true));
  document.getElementById('toggle-preview')?.addEventListener('click', () => {
    previewMode = !previewMode;
    layout.classList.toggle('show-preview', previewMode);
    if (!previewMode) editor.focus();
  });
  document.getElementById('close-preview')?.addEventListener('click', () => {
    previewMode = false;
    layout.classList.remove('show-preview');
    editor.focus();
  });

  editor.addEventListener('input', () => {
    current.content = editor.value;
    current.dirty = current.content !== current.saved;
    updateMeta();
    renderPreview();
    scheduleSave();
  });

  document.querySelectorAll('[data-insert]').forEach((btn) => btn.addEventListener('click', () => insertSnippet(btn.dataset.insert)));

  editor.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      saveCurrent(true);
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      const start = editor.selectionStart;
      const end = editor.selectionEnd;
      editor.value = `${editor.value.slice(0, start)}  ${editor.value.slice(end)}`;
      editor.selectionStart = editor.selectionEnd = start + 2;
      editor.dispatchEvent(new Event('input'));
    }
  });

  function scopeOptions(selected) {
    const options = [{ id: '_studio', label: 'Studio 工作区' }];
    if (selected && selected !== '_studio' && !state.conversations.some((c) => c.id === selected)) {
      options.push({ id: selected, label: '当前对话工作区' });
    }
    for (const conv of state.conversations) {
      options.push({ id: conv.id, label: `${conv.title || '新对话'} · ${conv.workspaceName || ''}` });
    }
    return options.map((opt) => `<option value="${esc(opt.id)}" ${opt.id === selected ? 'selected' : ''}>${esc(opt.label)}</option>`).join('');
  }

  async function loadFiles(selectPath = '') {
    listEl.innerHTML = loadingLine('读取文档');
    try {
      const data = await api(`/api/workspaces/${encodeURIComponent(scope)}/files?recursive=1&ext=md`);
      files = data.items || [];
      document.getElementById('doc-list-status').textContent = `${files.length} 个文档`;
      renderFileList();
      const target = files.find((f) => f.path === selectPath)
        || files.find((f) => f.path === current.path)
        || files[0];
      if (target) await openFile(target.path);
      else clearEditor(`这个工作区还没有 Markdown 文档。点击右上角新建。`);
    } catch (err) {
      listEl.innerHTML = `<div class="notice notice-ochre"><div>${esc(err.message)}</div></div>`;
    }
  }

  function renderFileList() {
    if (!files.length) {
      listEl.innerHTML = `<div class="doc-empty">暂无 Markdown 文档。</div>`;
      return;
    }
    listEl.innerHTML = files.map((file) => `<button class="doc-item ${current.path === file.path ? 'active' : ''}" data-doc="${esc(file.path)}">
      ${icon('file', 13)}<span class="name" title="${esc(file.path)}">${esc(file.path)}</span>
      <span class="del" data-doc-del="${esc(file.path)}" role="button" title="删除">${icon('trash', 12)}</span>
    </button>`).join('');
    listEl.querySelectorAll('[data-doc]').forEach((btn) => btn.addEventListener('click', async (event) => {
      if (event.target.closest('[data-doc-del]')) return;
      if (btn.dataset.doc === current.path) return;
      await saveCurrent();
      await openFile(btn.dataset.doc);
    }));
    listEl.querySelectorAll('[data-doc-del]').forEach((el) => el.addEventListener('click', async (event) => {
      event.stopPropagation();
      await deleteFile(el.dataset.docDel);
    }));
  }

  async function openFile(path) {
    if (loadingDoc) return;
    loadingDoc = true;
    try {
      const data = await api(`/api/workspaces/${encodeURIComponent(scope)}/file?path=${encodeURIComponent(path)}`);
      current = { path, content: data.content || '', saved: data.content || '', dirty: false, size: data.size };
      editor.value = current.content;
      editor.disabled = false;
      nameEl.textContent = path;
      updateMeta();
      renderPreview();
      setSaveStatus('已保存');
      renderFileList();
    } catch (err) {
      toast(err.message, { type: 'error' });
    } finally {
      loadingDoc = false;
    }
  }

  function clearEditor(message) {
    current = { path: '', content: '', saved: '', dirty: false, size: 0 };
    editor.value = '';
    editor.disabled = true;
    nameEl.textContent = '未选择文档';
    meta.textContent = '—';
    setSaveStatus('—');
    preview.innerHTML = emptyState({ iconName: 'fileplus', title: '没有打开的文档', text: message });
    renderFileList();
  }

  function updateMeta() {
    const chars = current.content.length;
    const lines = current.content ? current.content.split('\n').length : 0;
    meta.textContent = current.path ? `${chars} 字符 · ${lines} 行` : '—';
    if (current.dirty) setSaveStatus('未保存');
  }

  function setSaveStatus(text) {
    saveStatus.textContent = text;
    saveStatus.classList.toggle('mini', true);
  }

  function renderPreview() {
    preview.innerHTML = current.content.trim()
      ? renderMarkdown(current.content)
      : emptyState({ iconName: 'file', title: '空白文档', text: '在左侧开始写。' });
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveCurrent(false), 1200);
  }

  async function saveCurrent(showToast = false) {
    if (!current.path || !current.dirty) {
      if (showToast && current.path) toast('文档已是最新', { type: 'default' });
      return true;
    }
    clearTimeout(saveTimer);
    try {
      setSaveStatus('保存中…');
      await api(`/api/workspaces/${encodeURIComponent(scope)}/file?path=${encodeURIComponent(current.path)}`, {
        method: 'PUT',
        body: { content: current.content }
      });
      current.saved = current.content;
      current.dirty = false;
      setSaveStatus(`已保存 ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`);
      if (showToast) toast('文档已保存', { type: 'success' });
      return true;
    } catch (err) {
      setSaveStatus('保存失败');
      if (showToast) toast(err.message, { type: 'error' });
      return false;
    }
  }

  async function deleteFile(path) {
    const ok = await confirmDialog({ title: `删除文档「${path}」`, message: '文件会从工作区中删除，无法撤销。', confirmLabel: '删除', danger: true });
    if (!ok) return;
    try {
      await api(`/api/workspaces/${encodeURIComponent(scope)}/file?path=${encodeURIComponent(path)}`, { method: 'DELETE' });
      if (current.path === path) {
        current = { path: '', content: '', saved: '', dirty: false, size: 0 };
        editor.value = '';
      }
      await loadFiles();
      toast('文档已删除', { type: 'success' });
    } catch (err) { toast(err.message, { type: 'error' }); }
  }

  function insertSnippet(kind) {
    if (!current.path) { toast('先创建或选择一个文档', { type: 'default' }); return; }
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    const selected = editor.value.slice(start, end);
    const snippets = {
      h1: ['# ', '', '标题'],
      h2: ['## ', '', '小标题'],
      bold: ['**', '**', selected || '加粗文字'],
      italic: ['*', '*', selected || '斜体文字'],
      list: ['- ', '', selected || '列表项'],
      quote: ['> ', '', selected || '引用内容'],
      code: ['```\n', '\n```', selected || '代码'],
      link: ['[', '](https://)', selected || '链接文字']
    };
    const [before, after, fallback] = snippets[kind] || ['', '', ''];
    const insert = selected || fallback;
    editor.value = editor.value.slice(0, start) + before + insert + after + editor.value.slice(end);
    editor.selectionStart = start + before.length;
    editor.selectionEnd = start + before.length + insert.length;
    editor.focus();
    editor.dispatchEvent(new Event('input'));
  }

  await loadFiles('');
  if (previewMode) layout.classList.add('show-preview');

  return () => {
    destroyed = true;
    clearTimeout(saveTimer);
    if (current.path && current.dirty) {
      fetch(`/api/workspaces/${encodeURIComponent(scope)}/file?path=${encodeURIComponent(current.path)}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: current.content }),
        keepalive: true
      }).catch(() => {});
    }
  };
}

/* ==========================================================================
   Images
   ========================================================================== */

export async function mountImages(ctx) {
  ctx.setTopbar({ left: crumbs('图片生成') });
  const provider = activeProvider();
  let images = [];
  let generating = false;
  let destroyed = false;

  ctx.view.innerHTML = `<div class="page">
    ${hero({
      label: 'Cuti Studio',
      title: '图片生成',
      description: '把想法变成图像。调用兼容的 /images/generations 接口，结果直接保存到 Studio 工作区；演示模式会生成本地极简构图。',
      actions: `<button class="btn btn-outline" id="open-image-folder">${icon('folder-open', 16)}图片文件夹</button>`
    })}
    <form class="image-form" id="image-form">
      <label class="field"><span class="field-label">提示词</span>
        <textarea class="input" id="image-prompt" rows="3" placeholder="描述主体、构图、光线、材质、色彩、风格与画面比例。不要只写一个词。"></textarea>
      </label>
      <div class="row-8">
        <button type="button" class="filter-chip" data-prompt="黑白极简的海报，四块几何色块，粗体无衬线字，强对比，直角构图">黑白海报</button>
        <button type="button" class="filter-chip" data-prompt="一张两色摄影风格的建筑照片，强烈的阳光与硬阴影，极简构图">两色建筑</button>
        <button type="button" class="filter-chip" data-prompt="极简产品静物，白色背景，一个黑色几何物体，柔和但清晰的光线">产品静物</button>
        <button type="button" class="filter-chip" data-prompt="未来感的数据可视化海报，黑色背景，薄荷绿与粉色线条，严格网格">数据海报</button>
      </div>
      <div class="image-form-row">
        <label class="field"><span class="field-label">提供商</span>
          <select class="input" id="image-provider">${state.settings.providers.map((p) => `<option value="${esc(p.id)}" ${p.id === provider?.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        </label>
        <label class="field"><span class="field-label">图片模型（可选）</span>
          <input class="input" id="image-model" placeholder="${esc(provider?.imageModel || '默认使用接口支持的模型')}" />
        </label>
        <label class="field"><span class="field-label">尺寸</span>
          <select class="input" id="image-size">
            <option value="1024x1024">1 : 1 · 1024</option>
            <option value="1536x1024">3 : 2 · 1536</option>
            <option value="1024x1536">2 : 3 · 1024</option>
          </select>
        </label>
        <label class="field"><span class="field-label">数量</span>
          <select class="input" id="image-count"><option>1</option><option>2</option><option>3</option><option>4</option></select>
        </label>
        <button class="btn" type="submit" id="image-generate">${icon('image', 16)}生成图片</button>
      </div>
      ${provider?.type === 'demo' ? `<div class="image-note">当前为演示模式：会生成可预览的 SVG 构图，不消耗外部图片额度。接入真实提供商后使用 /images/generations。</div>` : ''}
      <div id="image-status"></div>
    </form>

    <div class="section" style="margin-top:40px">
      <div class="section-head"><div><h2 class="section-title">Studio 图片</h2><p class="section-desc">保存在 Studio 工作区 images/ 文件夹。</p></div><span class="badge badge-outline" id="image-count-label">0</span></div>
      <div class="image-grid" id="image-grid">${loadingLine('读取图片')}</div>
    </div>
  </div>`;

  document.getElementById('open-image-folder')?.addEventListener('click', async () => {
    try { await api('/api/workspaces/_studio/open', { method: 'POST' }); } catch (err) { toast(err.message, { type: 'error' }); }
  });
  document.querySelectorAll('[data-prompt]').forEach((btn) => btn.addEventListener('click', () => {
    document.getElementById('image-prompt').value = btn.dataset.prompt;
    document.getElementById('image-prompt').focus();
  }));

  document.getElementById('image-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (generating) return;
    const prompt = document.getElementById('image-prompt').value.trim();
    if (!prompt) { toast('先写一段提示词', { type: 'error' }); document.getElementById('image-prompt').focus(); return; }
    generating = true;
    const btn = document.getElementById('image-generate');
    btn.disabled = true;
    btn.innerHTML = `<span class="loading-square" style="background:#fff"></span>生成中`;
    const status = document.getElementById('image-status');
    status.innerHTML = `<div class="notice mt-8"><div>正在调用图片接口。通常需要 10–60 秒。</div></div>`;
    try {
      const data = await api('/api/studio/images', {
        method: 'POST',
        body: {
          prompt,
          providerId: document.getElementById('image-provider').value,
          model: document.getElementById('image-model').value.trim(),
          size: document.getElementById('image-size').value,
          count: Number(document.getElementById('image-count').value),
          scope: '_studio'
        }
      });
      status.innerHTML = `<div class="notice mt-8"><div><div class="notice-title">完成</div>${esc(data.note || '图片已生成并保存。')}</div></div>`;
      await loadImages();
      toast('图片已生成', { type: 'success' });
    } catch (err) {
      if (!destroyed) {
        status.innerHTML = `<div class="notice notice-ochre mt-8"><div>${esc(err.message)}</div></div>`;
        toast(err.message, { type: 'error' });
      }
    } finally {
      generating = false;
      if (!destroyed) {
        btn.disabled = false;
        btn.innerHTML = `${icon('image', 16)}生成图片`;
      }
    }
  });

  async function loadImages() {
    try {
      const data = await api('/api/images?scope=_studio');
      images = data.items || [];
      renderImages();
    } catch (err) {
      document.getElementById('image-grid').innerHTML = `<div class="notice notice-ochre"><div>${esc(err.message)}</div></div>`;
    }
  }

  function renderImages() {
    const grid = document.getElementById('image-grid');
    if (!grid) return;
    document.getElementById('image-count-label').textContent = String(images.length);
    if (!images.length) {
      grid.innerHTML = emptyState({ iconName: 'image', title: '还没有图片', text: '写一段具体的提示词，生成第一张。' });
      return;
    }
    grid.innerHTML = images.map((image) => `<div class="image-card">
      <button type="button" data-image-open="${esc(image.url)}" data-image-name="${esc(image.name)}" aria-label="放大 ${esc(image.name)}">
        <img src="${esc(image.url)}" alt="${esc(image.name)}" loading="lazy" />
      </button>
      <div class="image-card-meta">
        <span class="name" title="${esc(image.name)}">${esc(image.name)}</span>
        <span class="mini">${fmtBytes(image.size)}</span>
      </div>
    </div>`).join('');
    grid.querySelectorAll('[data-image-open]').forEach((btn) => btn.addEventListener('click', () => {
      openModal({
        title: btn.dataset.imageName,
        wide: true,
        body: `<div class="file-viewer"><img src="${esc(btn.dataset.imageOpen)}" alt="${esc(btn.dataset.imageName)}" /></div>`,
        actions: [
          { label: '下载', variant: 'outline', onClick: () => { window.open(`${btn.dataset.imageOpen}&download=1`, '_blank'); } },
          { label: '关闭', variant: 'primary' }
        ]
      });
    }));
  }

  await loadImages();
  return () => { destroyed = true; };
}
