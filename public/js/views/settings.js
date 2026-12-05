import { api } from '../api.js';
import { icon } from '../icons.js';
import { state } from '../state.js';
import {
  esc, toast, fmtDate, openModal, confirmDialog, hero, badge, modelSelectHtml
} from '../ui.js';

const PROVIDER_PRESETS = [
  { name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini', models: ['gpt-4.1', 'gpt-4.1-mini', 'o4-mini'], imageModel: 'gpt-image-1' },
  { name: 'Moonshot Kimi', baseUrl: 'https://api.moonshot.cn/v1', model: 'kimi-k2-0711-preview', models: ['kimi-k2-0711-preview', 'moonshot-v1-128k'], imageModel: '' },
  { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', models: ['deepseek-chat', 'deepseek-reasoner'], imageModel: '' },
  { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4.1-mini', models: ['openai/gpt-4.1-mini', 'anthropic/claude-sonnet-4'], imageModel: '' },
  { name: 'SiliconFlow', baseUrl: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3', models: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct'], imageModel: '' },
  { name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', models: ['llama-3.3-70b-versatile'], imageModel: '' },
  { name: 'Ollama', baseUrl: 'http://localhost:11434/v1', model: 'qwen3:8b', models: ['qwen3:8b', 'llama3.2'], imageModel: '' },
  { name: '自定义中转', baseUrl: 'https://api.example.com/v1', model: '', models: [], imageModel: '' }
];

export async function mountSettings(ctx) {
  ctx.setTopbar({
    left: `<div class="crumbs"><span>Cuti</span><span class="sep">/</span><span class="current">设置</span></div>`,
    actions: `<button class="btn btn-sm" id="save-settings-top">保存设置</button>`
  });

  let settings = JSON.parse(JSON.stringify(state.settings));
  let editingId = null;
  let dirty = false;
  let saving = false;
  let testBusy = false;
  let observer = null;

  ctx.view.innerHTML = `<div class="page">
    ${hero({
      label: 'Preferences',
      title: '设置',
      description: 'API、工作区、通知与上下文。所有配置都保存在本机 data/settings.json；API Key 不会离开这台电脑。',
      extra: `<div class="panel-hero-extra">${badge('本地保存', 'outline')}${badge('OpenAI 兼容', 'mint')}${badge(`v${esc(state.bootstrap?.version || '1.0.0')}`, 'outline')}</div>`
    })}
    <div class="settings-layout">
      <nav class="settings-nav" aria-label="设置分区">
        <button class="active" data-goto="settings-api">API 配置</button>
        <button data-goto="settings-workspace">工作区</button>
        <button data-goto="settings-notifications">通知</button>
        <button data-goto="settings-context">上下文</button>
        <button data-goto="settings-about">关于</button>
      </nav>
      <div class="settings-main">
        <section class="settings-section" id="settings-api">
          <div class="settings-section-head">
            <div><div class="eyebrow">Providers</div><h2>API 配置</h2></div>
            <button class="btn btn-outline btn-sm" id="add-provider">${icon('plus', 14)}添加提供商</button>
          </div>
          <p class="section-desc" style="margin-bottom:18px">支持任意 OpenAI 兼容端点。第三方中转、OpenCode、Pi、Ollama、LM Studio 都可以填 Base URL。</p>
          <div class="provider-list" id="provider-list"></div>
          <div class="mt-24">
            <div class="zone-label">快速添加</div>
            <div class="preset-buttons" id="provider-presets"></div>
          </div>
          <div id="provider-editor-root"></div>
          <div class="section" style="margin-top:40px">
            <div class="section-head"><div><h2 class="section-title">搜索</h2><p class="section-desc">联网搜索默认使用 DuckDuckGo；也可以填入自建 SearXNG。</p></div></div>
            <div class="form-grid">
              <label class="field"><span class="field-label">搜索提供方</span>
                <select class="input" id="search-provider">
                  <option value="duckduckgo" ${settings.search?.provider !== 'searxng' ? 'selected' : ''}>DuckDuckGo</option>
                  <option value="searxng" ${settings.search?.provider === 'searxng' ? 'selected' : ''}>SearXNG</option>
                </select>
              </label>
              <label class="field"><span class="field-label">SearXNG Base URL</span><input class="input" id="search-url" value="${esc(settings.search?.searxngUrl || '')}" placeholder="http://localhost:8080" /></label>
              <label class="field"><span class="field-label">SearXNG Token（可选）</span><input class="input" id="search-key" type="password" placeholder="${settings.search?.apiKey ? '已保存' : '无需填写'}" /></label>
            </div>
          </div>
        </section>

        <section class="settings-section" id="settings-workspace">
          <div class="settings-section-head"><div><div class="eyebrow">Local files</div><h2>工作区</h2></div></div>
          <p class="section-desc" style="margin-bottom:18px">每个对话会在这里创建一个独立文件夹。AI 的文件工具只能访问当前对话工作区内部。</p>
          <label class="field"><span class="field-label">工作区总目录</span><input class="input input-code" id="workspace-root" value="${esc(settings.workspaceRoot || '')}" /></label>
          <div class="form-actions mt-8">
            <button class="btn btn-outline btn-sm" id="save-open-workspace">${icon('folder-open', 14)}保存并打开 Studio</button>
            <span class="mini" id="workspace-hint">${esc(state.bootstrap?.paths?.workspaceRoot || '')}</span>
          </div>
          <div class="form-grid mt-24">
            <label class="field"><span class="field-label">Python 解释器</span><input class="input input-code" id="python-path" value="${esc(settings.pythonPath || 'python')}" placeholder="python" /></label>
            <label class="field"><span class="field-label">数据目录（只读）</span><input class="input input-code" value="${esc(state.bootstrap?.paths?.data || '')}" disabled /></label>
          </div>
          <div class="notice notice-black mt-24"><div><div class="notice-title">安全边界</div>工具路径被限制在工作区内；但 Python 代码本身拥有当前用户的系统权限。只运行你信任的对话。</div></div>
        </section>

        <section class="settings-section" id="settings-notifications">
          <div class="settings-section-head"><div><div class="eyebrow">Push</div><h2>通知</h2></div></div>
          <div class="toggle-row">
            <div class="toggle-copy"><div class="toggle-title">任务通知</div><div class="toggle-desc">定时任务完成后写入通知中心，并在允许时发送系统通知。</div></div>
            <button class="switch ${settings.notifications?.enabled ? 'on' : ''}" data-toggle="enabled" role="switch" aria-checked="${Boolean(settings.notifications?.enabled)}"></button>
          </div>
          <div class="toggle-row">
            <div class="toggle-copy"><div class="toggle-title">每日打开概览</div><div class="toggle-desc">每天第一次打开页面时生成一条今日概览：用量、启用任务与未读通知。</div></div>
            <button class="switch ${settings.notifications?.dailyDigest ? 'on' : ''}" data-toggle="dailyDigest" role="switch" aria-checked="${Boolean(settings.notifications?.dailyDigest)}"></button>
          </div>
          <div class="toggle-row">
            <div class="toggle-copy"><div class="toggle-title">桌面通知</div><div class="toggle-desc">需要浏览器授权。任务完成且页面在后台时仍可收到系统通知。</div></div>
            <button class="switch ${settings.notifications?.desktop ? 'on' : ''}" data-toggle="desktop" role="switch" aria-checked="${Boolean(settings.notifications?.desktop)}"></button>
          </div>
          <div class="form-actions mt-16">
            <button class="btn btn-outline btn-sm" id="request-notification">请求桌面通知权限</button>
            <button class="btn btn-ghost btn-sm" id="test-notification">发送测试通知</button>
            <span class="mini" id="notification-permission">${notificationPermissionText()}</span>
          </div>
        </section>

        <section class="settings-section" id="settings-context">
          <div class="settings-section-head"><div><div class="eyebrow">Model behaviour</div><h2>上下文</h2></div></div>
          <div class="form-grid">
            <label class="field"><span class="field-label">保留历史消息数</span><input class="input" id="context-history" type="number" min="6" max="100" value="${Number(settings.context?.maxHistory || 40)}" /></label>
            <label class="field"><span class="field-label">最大工具轮数</span><input class="input" id="context-tools" type="number" min="1" max="12" value="${Number(settings.context?.maxToolRounds || 8)}" /></label>
            <label class="field"><span class="field-label">Temperature</span><input class="input" id="context-temp" type="number" min="0" max="2" step="0.1" value="${Number(settings.context?.temperature ?? 0.7)}" /></label>
          </div>
          <p class="section-desc mt-16">历史消息越多，上下文越完整，消耗也越高。工具轮数仅在模型主动调用工具时生效。</p>
        </section>

        <section class="settings-section" id="settings-about">
          <div class="settings-section-head"><div><div class="eyebrow">About</div><h2>关于 CutiAIBrowser</h2></div></div>
          <div class="settings-about">
            <div class="about-cell"><div class="about-label">Version</div><div class="about-value">${esc(state.bootstrap?.version || '1.0.0')}</div></div>
            <div class="about-cell"><div class="about-label">Platform</div><div class="about-value">${esc(state.bootstrap?.platform || '')}</div></div>
            <div class="about-cell"><div class="about-label">Data</div><div class="about-value">${esc(state.bootstrap?.paths?.data || '')}</div></div>
            <div class="about-cell"><div class="about-label">Workspaces</div><div class="about-value">${esc(state.bootstrap?.paths?.workspaceRoot || '')}</div></div>
          </div>
          <div class="section mt-32">
            <div class="flat-card stack-8">
              <div><strong>API 兼容：</strong>OpenAI Chat Completions 与 Images Generations 协议。任何兼容端点都可以接入。</div>
              <div><strong>本地优先：</strong>对话、工作区、插件配置、用量与生成文件都保存在本机。</div>
              <div><strong>权限：</strong>Python 工具会在本机执行代码；MCP 服务器会启动本地进程。请只使用可信配置。</div>
              <div><strong>字体：</strong>界面优先使用 Inter，缺省回退到系统无衬线字体。</div>
            </div>
          </div>
          <div class="form-actions mt-16">
            <button class="btn btn-ghost btn-sm" id="reload-app">${icon('refresh', 14)}重新加载界面</button>
          </div>
        </section>

        <div class="save-bar">
          <span class="save-note" id="save-state">${dirty ? '有未保存的修改' : '所有更改已保存'}</span>
          <div class="form-actions">
            <button class="btn btn-outline" id="reset-settings">放弃修改</button>
            <button class="btn" id="save-settings">保存设置</button>
          </div>
        </div>
      </div>
    </div>
  </div>`;

  const topSave = document.getElementById('save-settings-top');
  topSave?.addEventListener('click', () => saveAll());
  document.getElementById('save-settings')?.addEventListener('click', () => saveAll());
  document.getElementById('reset-settings')?.addEventListener('click', async () => {
    if (dirty) {
      const ok = await confirmDialog({ title: '放弃修改', message: '未保存的设置将恢复为服务器上的当前值。', confirmLabel: '放弃修改' });
      if (!ok) return;
    }
    location.reload();
  });
  document.getElementById('reload-app')?.addEventListener('click', () => location.reload());

  /* navigation */
  const gotoButtons = [...document.querySelectorAll('[data-goto]')];
  gotoButtons.forEach((btn) => btn.addEventListener('click', () => {
    gotoButtons.forEach((b) => b.classList.toggle('active', b === btn));
    document.getElementById(btn.dataset.goto)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  try {
    observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const id = entry.target.id;
        gotoButtons.forEach((b) => b.classList.toggle('active', b.dataset.goto === id));
      }
    }, { root: ctx.view, threshold: 0.12, rootMargin: '-20% 0px -60% 0px' });
    document.querySelectorAll('.settings-section').forEach((section) => observer.observe(section));
  } catch { /* noop */ }

  /* mark dirty on edits */
  ctx.view.addEventListener('input', onFieldChange);
  ctx.view.addEventListener('change', onFieldChange);
  function onFieldChange(event) {
    if (event.target.closest('#provider-editor-root')) return;
    dirty = true;
    updateDirty();
  }

  /* notifications toggles */
  document.querySelectorAll('[data-toggle]').forEach((btn) => btn.addEventListener('click', async () => {
    const key = btn.dataset.toggle;
    const next = !settings.notifications[key];
    if (key === 'desktop' && next && 'Notification' in window && Notification.permission === 'default') {
      const permission = await Notification.requestPermission();
      document.getElementById('notification-permission').textContent = notificationPermissionText();
      if (permission !== 'granted') {
        toast('浏览器未授予桌面通知权限', { type: 'error' });
      }
    }
    settings.notifications[key] = next;
    btn.classList.toggle('on', next);
    btn.setAttribute('aria-checked', String(next));
    dirty = true;
    updateDirty();
  }));

  document.getElementById('request-notification')?.addEventListener('click', async () => {
    if (!('Notification' in window)) { toast('当前浏览器不支持桌面通知', { type: 'error' }); return; }
    const permission = await Notification.requestPermission();
    document.getElementById('notification-permission').textContent = notificationPermissionText();
    toast(permission === 'granted' ? '桌面通知已授权' : '未获得桌面通知权限', { type: permission === 'granted' ? 'success' : 'error' });
  });

  document.getElementById('test-notification')?.addEventListener('click', () => {
    toast('这是一条测试通知。任务完成后会以同样方式提醒你。', { title: 'Cuti 通知测试', duration: 6000 });
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification('Cuti 通知测试', { body: '任务完成后会以同样方式提醒你。' });
    }
  });

  document.getElementById('save-open-workspace')?.addEventListener('click', async () => {
    const ok = await saveAll();
    if (!ok) return;
    try {
      await api('/api/workspaces/_studio/open', { method: 'POST' });
      toast('已在资源管理器中打开 Studio 工作区', { type: 'success' });
    } catch (err) { toast(err.message, { type: 'error' }); }
  });

  /* providers */
  renderProviders();

  document.getElementById('add-provider')?.addEventListener('click', () => {
    editingId = '__new__';
    renderProviderEditor({
      id: `custom-${Date.now().toString(36)}`,
      name: '',
      type: 'openai',
      baseUrl: '',
      apiKey: '',
      hasKey: false,
      model: '',
      models: [],
      imageModel: '',
      note: ''
    });
  });

  document.getElementById('provider-presets').innerHTML = PROVIDER_PRESETS.map((preset, index) => `<button data-preset="${index}" type="button">${esc(preset.name)}</button>`).join('');
  document.querySelectorAll('[data-preset]').forEach((btn) => btn.addEventListener('click', () => {
    const preset = PROVIDER_PRESETS[Number(btn.dataset.preset)];
    if (!preset) return;
    editingId = '__new__';
    renderProviderEditor({
      id: `custom-${Date.now().toString(36)}`,
      name: preset.name,
      type: 'openai',
      baseUrl: preset.baseUrl,
      apiKey: '',
      hasKey: false,
      model: preset.model,
      models: preset.models,
      imageModel: preset.imageModel,
      note: ''
    });
    document.getElementById('provider-editor-root')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }));

  function renderProviders() {
    const list = document.getElementById('provider-list');
    if (!list) return;
    list.innerHTML = settings.providers.map((provider) => {
      const active = provider.id === settings.activeProviderId;
      return `<div class="provider-row">
        <div class="provider-info">
          <div class="provider-name">${esc(provider.name)} ${active ? badge('默认', 'mint') : ''} ${provider.type === 'demo' ? badge('Demo', 'yellow') : provider.hasKey ? badge('Key 已保存', 'outline') : badge('缺少 Key', 'ochre')}</div>
          <div class="provider-url">${esc(provider.baseUrl || '无需 Base URL')}</div>
          <div class="provider-models">${esc(provider.model || '未设置模型')}${provider.models?.length > 1 ? ` · ${provider.models.length} 个模型` : ''}${provider.imageModel ? ` · 图片 ${provider.imageModel}` : ''}</div>
        </div>
        <div class="provider-actions">
          <button class="btn btn-outline btn-sm" data-provider-edit="${esc(provider.id)}">编辑</button>
          ${active ? '' : `<button class="btn btn-ghost btn-sm" data-provider-default="${esc(provider.id)}">设为默认</button>`}
          ${provider.type === 'demo' ? '' : `<button class="icon-btn" data-provider-del="${esc(provider.id)}" title="删除提供商" aria-label="删除提供商">${icon('trash', 15)}</button>`}
        </div>
      </div>`;
    }).join('');
    list.querySelectorAll('[data-provider-edit]').forEach((btn) => btn.addEventListener('click', () => {
      const provider = settings.providers.find((p) => p.id === btn.dataset.providerEdit);
      if (provider) { editingId = provider.id; renderProviderEditor(provider); }
    }));
    list.querySelectorAll('[data-provider-default]').forEach((btn) => btn.addEventListener('click', async () => {
      const provider = settings.providers.find((p) => p.id === btn.dataset.providerDefault);
      if (!provider) return;
      settings.activeProviderId = provider.id;
      settings.activeModel = provider.model || provider.models?.[0] || '';
      await persistProviders('默认模型已更新');
    }));
    list.querySelectorAll('[data-provider-del]').forEach((btn) => btn.addEventListener('click', async () => {
      const provider = settings.providers.find((p) => p.id === btn.dataset.providerDel);
      if (!provider) return;
      const ok = await confirmDialog({ title: `删除「${provider.name}」`, message: '提供商配置会被移除。已生成的对话不受影响。', confirmLabel: '删除', danger: true });
      if (!ok) return;
      settings.providers = settings.providers.filter((p) => p.id !== provider.id);
      if (settings.activeProviderId === provider.id) {
        const next = settings.providers[0];
        settings.activeProviderId = next?.id || 'demo';
        settings.activeModel = next?.model || 'cuti-demo';
      }
      if (editingId === provider.id) closeEditor();
      await persistProviders('提供商已删除');
    }));
  }

  function renderProviderEditor(provider) {
    const isDemo = provider.type === 'demo';
    const isNew = editingId === '__new__';
    const root = document.getElementById('provider-editor-root');
    root.innerHTML = `<div class="provider-editor">
      <h3>${isNew ? '添加提供商' : `编辑 · ${esc(provider.name)}`}</h3>
      <div class="form-grid">
        <label class="field"><span class="field-label">显示名称</span><input class="input" id="provider-name" value="${esc(provider.name)}" placeholder="例如：我的中转站" /></label>
        <label class="field"><span class="field-label">类型</span>
          <select class="input" id="provider-type">
            <option value="openai" ${!isDemo ? 'selected' : ''}>OpenAI 兼容</option>
            <option value="demo" ${isDemo ? 'selected' : ''}>本地演示</option>
          </select>
        </label>
        <label class="field field-full"><span class="field-label">Base URL</span><input class="input input-code" id="provider-base" value="${esc(provider.baseUrl || '')}" placeholder="https://api.openai.com/v1" /></label>
        <label class="field field-full"><span class="field-label">API Key</span><input class="input input-code" id="provider-key" type="password" placeholder="${provider.hasKey ? '已保存（留空保持不变）' : 'sk-...'}" /></label>
        <label class="field"><span class="field-label">默认文本模型</span><input class="input input-code" id="provider-model" value="${esc(provider.model || '')}" placeholder="gpt-4.1-mini" /></label>
        <label class="field"><span class="field-label">图片模型（可选）</span><input class="input input-code" id="provider-image-model" value="${esc(provider.imageModel || '')}" placeholder="gpt-image-1" /></label>
        <label class="field field-full"><span class="field-label">可选模型（每行一个）</span><textarea class="input input-code" id="provider-models" rows="4" placeholder="gpt-4.1&#10;gpt-4.1-mini">${esc((provider.models || []).join('\n'))}</textarea></label>
        <label class="field field-full"><span class="field-label">备注（可选）</span><input class="input" id="provider-note" value="${esc(provider.note || '')}" placeholder="例如：公司中转、限制较多" /></label>
        ${provider.hasKey ? `<label class="field field-full"><span class="check-inline"><input type="checkbox" id="provider-clear-key" /> 清除已保存的 API Key</span></label>` : ''}
      </div>
      <div class="form-actions mt-16">
        <button class="btn" id="provider-save">${isNew ? '保存提供商' : '保存更改'}</button>
        <button class="btn btn-outline" id="provider-test" ${isDemo ? 'disabled' : ''}>测试连接 / 拉取模型</button>
        <button class="btn btn-ghost" id="provider-cancel">取消</button>
        <span class="mini" id="provider-test-status"></span>
      </div>
    </div>`;
    document.getElementById('provider-type')?.addEventListener('change', (event) => {
      const demo = event.target.value === 'demo';
      document.getElementById('provider-base').disabled = demo;
      document.getElementById('provider-key').disabled = demo;
    });
    if (isDemo) {
      document.getElementById('provider-base').disabled = true;
      document.getElementById('provider-key').disabled = true;
    }
    document.getElementById('provider-cancel')?.addEventListener('click', () => { closeEditor(); editingId = null; });
    document.getElementById('provider-save')?.addEventListener('click', async () => {
      const type = document.getElementById('provider-type').value;
      const name = document.getElementById('provider-name').value.trim();
      const baseUrl = document.getElementById('provider-base').value.trim();
      const apiKey = document.getElementById('provider-key').value.trim();
      const model = document.getElementById('provider-model').value.trim();
      const imageModel = document.getElementById('provider-image-model').value.trim();
      const models = document.getElementById('provider-models').value.split('\n').map((line) => line.trim()).filter(Boolean);
      const clearKey = document.getElementById('provider-clear-key')?.checked;
      if (!name) { toast('请填写显示名称', { type: 'error' }); return; }
      if (type !== 'demo' && !baseUrl) { toast('OpenAI 兼容提供商需要 Base URL', { type: 'error' }); return; }
      if (model && !models.includes(model)) models.unshift(model);
      if (!model && models.length) { /* keep first as default below */ }
      const updated = {
        ...provider,
        id: provider.id,
        name,
        type,
        baseUrl,
        apiKey,
        model: model || models[0] || (type === 'demo' ? 'cuti-demo' : ''),
        models: models.length ? models : (model ? [model] : []),
        imageModel,
        note: document.getElementById('provider-note').value.trim(),
        clearApiKey: clearKey || undefined
      };
      const index = settings.providers.findIndex((p) => p.id === provider.id);
      if (index >= 0) settings.providers[index] = updated;
      else settings.providers.push(updated);
      if (settings.activeProviderId === updated.id) settings.activeModel = updated.model;
      if (isNew && settings.activeProviderId === 'demo' && type !== 'demo') {
        settings.activeProviderId = updated.id;
        settings.activeModel = updated.model;
        state.draft.providerId = updated.id;
        state.draft.model = updated.model;
      }
      await persistProviders('提供商已保存');
      closeEditor();
    });
    document.getElementById('provider-test')?.addEventListener('click', async () => {
      if (testBusy) return;
      testBusy = true;
      const btn = document.getElementById('provider-test');
      const status = document.getElementById('provider-test-status');
      btn.disabled = true;
      status.textContent = '连接中…';
      try {
        const providerPayload = {
          ...provider,
          name: document.getElementById('provider-name').value.trim(),
          type: document.getElementById('provider-type').value,
          baseUrl: document.getElementById('provider-base').value.trim(),
          apiKey: document.getElementById('provider-key').value.trim(),
          model: document.getElementById('provider-model').value.trim(),
          models: document.getElementById('provider-models').value.split('\n').map((s) => s.trim()).filter(Boolean)
        };
        const data = await api('/api/providers/test', { method: 'POST', body: { provider: providerPayload } });
        const models = data.models || [];
        const textarea = document.getElementById('provider-models');
        if (models.length) textarea.value = models.join('\n');
        if (models.length && !document.getElementById('provider-model').value.trim()) document.getElementById('provider-model').value = models[0];
        status.textContent = `连接成功 · ${models.length} 个模型：${models.slice(0, 6).join(' / ')}${models.length > 6 ? ' …' : ''}`;
        toast('连接成功', { type: 'success' });
      } catch (err) {
        status.textContent = `连接失败：${err.message}`;
        toast(`连接失败：${err.message}`, { type: 'error' });
      } finally {
        testBusy = false;
        btn.disabled = false;
      }
    });
  }

  function closeEditor() {
    document.getElementById('provider-editor-root').innerHTML = '';
    editingId = null;
  }

  async function persistProviders(message) {
    try {
      const payload = {
        providers: settings.providers.map(providerPayload),
        activeProviderId: settings.activeProviderId,
        activeModel: settings.activeModel
      };
      const data = await api('/api/settings', { method: 'PUT', body: payload });
      state.settings = data.settings;
      settings.providers = data.settings.providers;
      settings.activeProviderId = data.settings.activeProviderId;
      settings.activeModel = data.settings.activeModel;
      state.draft.providerId = data.settings.activeProviderId;
      state.draft.model = data.settings.activeModel;
      renderProviders();
      toast(message, { type: 'success' });
      return true;
    } catch (err) {
      toast(err.message, { type: 'error' });
      return false;
    }
  }

  function providerPayload(provider) {
    const { hasKey, ...rest } = provider;
    return {
      ...rest,
      apiKey: provider.apiKey || '',
      clearApiKey: provider.clearApiKey || undefined
    };
  }

  /* --------------------------- save all settings -------------------------- */

  async function saveAll() {
    if (saving) return false;
    if (editingId) {
      toast('请先保存或取消正在编辑的提供商', { type: 'default' });
      return false;
    }
    saving = true;
    const topBtn = document.getElementById('save-settings-top');
    const bottomBtn = document.getElementById('save-settings');
    [topBtn, bottomBtn].forEach((btn) => { if (btn) btn.disabled = true; });
    try {
      const payload = {
        workspaceRoot: document.getElementById('workspace-root').value.trim(),
        pythonPath: document.getElementById('python-path').value.trim() || 'python',
        search: {
          provider: document.getElementById('search-provider').value,
          searxngUrl: document.getElementById('search-url').value.trim(),
          apiKey: document.getElementById('search-key').value.trim() || settings.search?.apiKey || ''
        },
        notifications: settings.notifications,
        context: {
          maxHistory: clamp(Number(document.getElementById('context-history').value) || 40, 6, 100),
          maxToolRounds: clamp(Number(document.getElementById('context-tools').value) || 8, 1, 12),
          temperature: clamp(Number(document.getElementById('context-temp').value), 0, 2)
        },
        providers: settings.providers.map(providerPayload),
        activeProviderId: settings.activeProviderId,
        activeModel: settings.activeModel
      };
      const data = await api('/api/settings', { method: 'PUT', body: payload });
      state.settings = data.settings;
      settings = { ...settings, ...data.settings };
      state.draft.providerId = data.settings.activeProviderId;
      state.draft.model = data.settings.activeModel;
      document.getElementById('workspace-root').value = data.settings.workspaceRoot;
      document.getElementById('workspace-hint').textContent = data.settings.workspaceRoot;
      document.getElementById('search-key').value = '';
      document.getElementById('search-key').placeholder = data.settings.search?.apiKey ? '已保存' : '无需填写';
      document.getElementById('notification-permission').textContent = notificationPermissionText();
      dirty = false;
      updateDirty();
      toast('设置已保存', { type: 'success' });
      return true;
    } catch (err) {
      toast(err.message, { type: 'error' });
      return false;
    } finally {
      saving = false;
      [topBtn, bottomBtn].forEach((btn) => { if (btn) btn.disabled = false; });
    }
  }

  function updateDirty() {
    const stateEl = document.getElementById('save-state');
    if (stateEl) stateEl.textContent = dirty ? '有未保存的修改' : '所有更改已保存';
    const top = document.getElementById('save-settings-top');
    if (top) top.textContent = dirty ? '保存设置 *' : '保存设置';
  }

  return () => {
    if (observer) observer.disconnect();
  };
}

function clamp(value, min, max) {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function notificationPermissionText() {
  if (!('Notification' in window)) return '浏览器不支持桌面通知';
  const map = { granted: '已授权', denied: '已拒绝', default: '未请求权限' };
  return `权限：${map[Notification.permission] || Notification.permission}`;
}
