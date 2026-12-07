import { api } from '../api.js';
import { icon } from '../icons.js';
import { renderMarkdown } from '../markdown.js';
import { state, enabledPluginIds } from '../state.js';
import {
  esc, toast, openModal, confirmDialog, promptDialog, emptyState, loadingLine
} from '../ui.js';
import { mountHome } from './chat.js';

function modePlugins(ids) {
  const enabled = enabledPluginIds();
  const mcp = enabled.filter((id) => id.startsWith('mcp:'));
  return [...new Set([...ids, ...mcp])];
}

const MODES = {
  ppt: {
    label: 'PPT',
    icon: 'presentation',
    title: '做一份演示',
    placeholder: '描述主题、听众与页数',
    pluginIds: modePlugins(['web-search', 'files', 'image-gen', 'officecli', 'ppt-master', 'ppt-storyline', 'ppt-design', 'ppt-outline', 'ppt-data-story', 'ppt-speaker-notes']),
    suggestions: [
      { label: '产品发布', prompt: '做一份 8 页的产品发布演示：从用户痛点出发，给出解决方案、关键数据和行动号召。' },
      { label: '项目复盘', prompt: '做一份 10 页的项目复盘：目标、结果、偏差原因、经验与下一步。' },
      { label: '数据汇报', prompt: '做一份数据汇报演示：先写核心结论，再挑选支撑结论的关键数字与图表。' },
      { label: '极简提案', prompt: '做一份 6 页的极简提案：一句话论点、现状、冲突、方案、证据、行动。' }
    ]
  },
  research: {
    label: '深度研究',
    icon: 'microscope',
    title: '研究一个问题',
    placeholder: '写下需要系统研究的问题',
    pluginIds: modePlugins(['web-search', 'web-reader', 'academic-search', 'files', 'code-interpreter', 'research-deep', 'literature-review', 'research-method', 'statistics-review', 'citation-format', 'fact-check']),
    suggestions: [
      { label: '行业扫描', prompt: '系统研究一个行业：关键玩家、产品差异、真实需求、商业模式与未来两年的机会。' },
      { label: '技术评估', prompt: '评估一项技术的成熟度、适用边界、替代方案与落地风险，给出带来源的结论。' },
      { label: '文献综述', prompt: '围绕一个研究问题做文献综述：方法谱系、主要争议、研究空白与可复现的实验计划。' },
      { label: '决策备忘', prompt: '为一个重要决策写研究备忘：选项、证据、反方观点、不确定性与建议。' }
    ]
  },
  docs: {
    label: '文档',
    icon: 'file-text',
    title: '写一份文档',
    placeholder: '描述文档主题、读者与篇幅',
    pluginIds: modePlugins(['files', 'code-interpreter', 'officecli', 'ppt-master', 'doc-editor', 'longform-writer', 'summarizer', 'translation']),
    suggestions: [
      { label: '产品需求', prompt: '写一份产品需求文档：问题、目标、用户故事、范围、验收标准与风险。' },
      { label: '技术方案', prompt: '写一份技术方案：约束、架构、接口、数据模型、失败模式与验证计划。' },
      { label: '长文成稿', prompt: '围绕一个主题写一篇结构完整的长文，先给大纲，再写正文并保存到工作区。' },
      { label: '文档改写', prompt: '把一份粗糙的草稿改写为清晰、克制、可执行的文档，保留原意。' }
    ]
  },
  images: {
    label: '图片生成',
    icon: 'image',
    title: '生成一张图片',
    placeholder: '描述画面、构图、光线与风格',
    pluginIds: modePlugins(['image-gen', 'files', 'image-prompt', 'web-design']),
    suggestions: [
      { label: '极简海报', prompt: '生成一张极简海报：大留白、几何构图、克制的两色配色、清晰的视觉重心。' },
      { label: '产品静物', prompt: '生成一张产品静物图：柔和侧光、干净背景、真实材质、杂志级构图。' },
      { label: '建筑摄影', prompt: '生成一张建筑摄影：强烈阳光、硬阴影、低视角、几何线条与大面积留白。' },
      { label: '数据视觉', prompt: '生成一张数据可视化海报：深色背景、细线网格、少量高亮色、编辑设计感。' }
    ]
  }
};

async function mountModeHome(ctx, key) {
  const mode = { ...MODES[key], mode: key };
  ctx.setTopbar({
    left: '',
    actions: key === 'docs'
      ? `<a class="top-chip" href="#/docs/editor">${icon('shelf', 14)}<span>文档库</span></a>`
      : ''
  });
  return mountHome(ctx, mode);
}

export async function mountPpt(ctx) {
  return mountModeHome(ctx, 'ppt');
}

export async function mountResearch(ctx) {
  return mountModeHome(ctx, 'research');
}

export async function mountDocs(ctx) {
  return mountModeHome(ctx, 'docs');
}

export async function mountImages(ctx) {
  return mountModeHome(ctx, 'images');
}

/* ==========================================================================
   Document editor
   ========================================================================== */

export async function mountDocsEditor(ctx) {
  ctx.setTopbar({ left: '' });
  const scopeFromQuery = ctx.query.get('scope');
  let scope = scopeFromQuery || '_studio';
  let files = [];
  let current = { path: '', content: '', saved: '', dirty: false, size: 0 };
  let loadingDoc = false;
  let destroyed = false;
  let saveTimer = null;
  let previewMode = false;

  ctx.view.innerHTML = `<div class="page docs-page">
    <div class="page-head">
      <h1 class="page-title">文档库</h1>
      <div class="page-actions">
        <button class="btn btn-ghost btn-sm" id="open-doc-folder">${icon('folder-open', 15)}工作区</button>
        <button class="btn btn-sm" id="new-doc">${icon('fileplus', 15)}新建</button>
      </div>
    </div>
    <div class="docs-layout ${previewMode ? 'show-preview' : ''}" id="docs-layout">
      <aside class="doc-side">
        <div class="doc-side-head">
          <select class="input input-sm" id="doc-scope" aria-label="工作区">${scopeOptions(scope)}</select>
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
          <button class="icon-btn" id="toggle-preview" title="预览">${icon('eye', 15)}</button>
          <button class="icon-btn" id="save-doc" title="保存">${icon('save', 15)}</button>
        </div>
        <textarea class="doc-textarea" id="doc-editor" spellcheck="false" placeholder="选择或新建一个文档"></textarea>
        <div class="doc-status"><span id="doc-meta">—</span><span id="doc-save-status">—</span></div>
      </section>
      <section class="doc-pane doc-preview-pane">
        <div class="doc-toolbar">
          <span class="label">预览</span>
          <span class="spacer"></span>
          <button class="icon-btn" id="close-preview" title="返回编辑">${icon('edit', 15)}</button>
        </div>
        <div class="doc-preview" id="doc-preview">
          ${emptyState({ iconName: 'file', title: '没有打开的文档', text: '' })}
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
    history.replaceState(null, '', `#/docs/editor?scope=${encodeURIComponent(scope)}`);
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
      else clearEditor('这个工作区还没有 Markdown 文档');
    } catch (err) {
      listEl.innerHTML = `<div class="notice notice-ochre"><div>${esc(err.message)}</div></div>`;
    }
  }

  function renderFileList() {
    if (!files.length) {
      listEl.innerHTML = `<div class="doc-empty">暂无文档</div>`;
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
    preview.innerHTML = emptyState({ iconName: 'fileplus', title: '没有打开的文档', text: '' });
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
  }

  function renderPreview() {
    preview.innerHTML = current.content.trim()
      ? renderMarkdown(current.content)
      : emptyState({ iconName: 'file', title: '空白文档', text: '' });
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
      setSaveStatus('保存中');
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
    const ok = await confirmDialog({ title: `删除「${path}」`, message: '文件会从工作区中删除。', confirmLabel: '删除', danger: true });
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
    if (!current.path) { toast('先选择或新建一个文档', { type: 'default' }); return; }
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
