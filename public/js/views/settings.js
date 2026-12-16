import { api } from '../api.js';
import { icon } from '../icons.js';
import { state } from '../state.js';
import {
  esc, toast, fmtDate, fmtBytes, fmtNumber, openModal, closeModal, confirmDialog, hero, badge, modelSelectHtml
} from '../ui.js';
import { PROVIDER_PRESETS, PRESET_CATEGORIES } from '../provider-presets.js';
import { applyTheme, normalizeTheme, THEME_LABELS } from '../theme.js';

export async function mountSettings(ctx) {
  ctx.setTopbar({
    left: ''
  });

  let settings = JSON.parse(JSON.stringify(state.settings));
  let editingId = null;
  let dirty = false;
  let saving = false;
  let testBusy = false;
  let observer = null;
  let fallbackBing = settings.search?.fallbackBing !== false;
  let themePref = normalizeTheme(settings.ui?.theme);
  const initialSearchProvider = settings.search?.provider || 'auto';

  ctx.view.innerHTML = `<div class="page">
    <div class="page-head">
      <h1 class="page-title">设置</h1>
      <div class="page-actions">
        <span class="mini" id="save-state-top">${dirty ? '未保存' : ''}</span>
      </div>
    </div>
    <div class="settings-layout">
      <nav class="settings-nav" aria-label="设置分区">
        <button class="active" data-goto="settings-api">API</button>
        <button data-goto="settings-workspace">工作区</button>
        <button data-goto="settings-storage">存储</button>
        <button data-goto="settings-mobile">移动端</button>
        <button data-goto="settings-interface">界面</button>
        <button data-goto="settings-notifications">通知</button>
        <button data-goto="settings-context">上下文</button>
        <button data-goto="settings-about">关于</button>
      </nav>
      <div class="settings-main">
        <section class="settings-section" id="settings-api">
          <div class="settings-section-head">
            <div><h2>API</h2></div>
            <div class="form-actions">
              <button class="btn btn-sm" id="open-provider-presets">${icon('sparkles', 14)}快速添加</button>
              <button class="btn btn-outline btn-sm" id="add-provider">${icon('plus', 14)}手动配置</button>
            </div>
          </div>
          <div class="provider-list" id="provider-list"></div>
          <div class="preset-launch">
            <div class="preset-launch-copy">
              <div class="zone-label">快速添加</div>
              <p class="mini">OpenCode Go、Pi、Claude、OpenAI、Gemini、DeepSeek、Kimi 等 ${PROVIDER_PRESETS.length} 个 OpenAI 兼容服务，选中后自动填好地址与模型。</p>
            </div>
            <button class="btn btn-outline btn-sm" id="open-provider-presets-2">${icon('grid', 14)}浏览预设</button>
          </div>
          <div id="provider-editor-root"></div>
          <div class="section" style="margin-top:40px">
            <div class="section-head"><div><h2 class="section-title">搜索</h2></div></div>
            <div class="form-grid">
              <label class="field"><span class="field-label">搜索提供方</span>
                <select class="input" id="search-provider">
                  <option value="auto" ${initialSearchProvider === 'auto' ? 'selected' : ''}>自动（中文优先，Bing 兜底）</option>
                  <option value="sogou" ${initialSearchProvider === 'sogou' ? 'selected' : ''}>搜狗（国内推荐）</option>
                  <option value="360" ${initialSearchProvider === '360' ? 'selected' : ''}>360 搜索（国内）</option>
                  <option value="baidu" ${initialSearchProvider === 'baidu' ? 'selected' : ''}>百度（国内，可能触发验证）</option>
                  <option value="bing" ${initialSearchProvider === 'bing' ? 'selected' : ''}>Bing（国内/国际）</option>
                  <option value="duckduckgo" ${initialSearchProvider === 'duckduckgo' ? 'selected' : ''}>DuckDuckGo（需代理）</option>
                  <option value="searxng" ${initialSearchProvider === 'searxng' ? 'selected' : ''}>SearXNG（自建）</option>
                </select>
              </label>
            </div>
            <div class="form-grid mt-8" id="search-searxng-fields" style="${initialSearchProvider === 'searxng' ? '' : 'display:none'}">
              <label class="field"><span class="field-label">SearXNG URL</span><input class="input" id="search-url" value="${esc(settings.search?.searxngUrl || '')}" placeholder="http://localhost:8080" /></label>
              <label class="field"><span class="field-label">SearXNG Token</span><input class="input" id="search-key" type="password" placeholder="${settings.search?.apiKey ? '已保存' : ''}" /></label>
            </div>
            <div class="toggle-row mt-16">
              <div class="toggle-copy">
                <div class="toggle-title">主搜索无结果时自动切换其他引擎</div>
                <div class="toggle-desc">默认优先搜狗、360、百度，最后用 Bing 兜底。国内网络建议保持开启。</div>
              </div>
              <button class="switch ${fallbackBing ? 'on' : ''}" id="search-fallback-bing" role="switch" aria-checked="${fallbackBing}"></button>
            </div>
            <p class="mini mt-8">搜狗、360、百度、Bing 无需额外配置；DuckDuckGo 通常需要代理；SearXNG 需填写可用地址。start.bat 会自动探测系统代理或本机 7890 等端口并注入 HTTPS_PROXY（手动设置的环境变量优先）；使用 TUN 模式时无需任何配置。</p>
          </div>
        </section>

        <section class="settings-section" id="settings-workspace">
          <div class="settings-section-head"><div><h2>工作区</h2></div></div>
          <label class="field"><span class="field-label">工作区目录</span><input class="input input-code" id="workspace-root" value="${esc(settings.workspaceRoot || '')}" /></label>
          <div class="form-actions mt-8">
            <button class="btn btn-outline btn-sm" id="save-open-workspace">${icon('folder-open', 14)}保存并打开</button>
            <span class="mini" id="workspace-hint">${esc(state.bootstrap?.paths?.workspaceRoot || '')}</span>
          </div>
          <div class="form-grid mt-24">
            <label class="field"><span class="field-label">Python 命令</span><input class="input input-code" id="python-path" value="${esc(settings.pythonPath || 'python')}" placeholder="python" /></label>
            <label class="field"><span class="field-label">数据目录</span><input class="input input-code" value="${esc(state.bootstrap?.paths?.data || '')}" disabled /></label>
          </div>
          <p class="mini mt-8">命令执行工具默认优先使用这里的 Python；需要其他语言时直接运行对应命令。</p>
        </section>

        <section class="settings-section" id="settings-storage">
          <div class="settings-section-head">
            <div><h2>存储</h2></div>
            <button class="btn btn-ghost btn-sm" id="refresh-storage">${icon('refresh', 14)}刷新</button>
          </div>
          <p class="mini" style="margin-top:-8px">聊天缓存和创作产物占用本机磁盘，当前总计 <b id="storage-total">—</b>。清理只影响本地文件，不会调用模型。</p>
          <div class="storage-grid" id="storage-stats">
            <div class="storage-cell"><div class="storage-label">正在统计</div><div class="storage-value">—</div></div>
          </div>
          <div class="storage-actions">
            <div class="storage-action">
              <div class="toggle-copy">
                <div class="toggle-title">清理缓存</div>
                <div class="toggle-desc" id="storage-cache-desc">删除已删除对话的残留工作区、无效会话缓存和临时目录，不影响当前对话。</div>
              </div>
              <button class="btn btn-outline btn-sm" id="storage-clean-cache">清理缓存</button>
            </div>
            <div class="storage-action">
              <div class="toggle-copy">
                <div class="toggle-title">清空聊天记录</div>
                <div class="toggle-desc">删除所有对话消息与索引，工作区中的文件会保留。此操作不可撤销。</div>
              </div>
              <button class="btn btn-ochre btn-sm" id="storage-clear-history">清空聊天记录</button>
            </div>
          </div>
        </section>

        <section class="settings-section" id="settings-mobile">
          <div class="settings-section-head">
            <div><h2>移动端</h2></div>
            <span class="mobile-runtime-chip ${state.bootstrap?.runtime?.android ? '' : 'warn'}" id="mobile-runtime-chip">
              <span class="dot"></span>${esc(state.bootstrap?.runtime?.label || '本机')}
            </span>
          </div>
          <p class="mini" style="margin-top:-8px">后台运行、存储保留策略与内存上限。手机上建议保持低内存模式；清理不会删除当前对话。</p>
          <div class="storage-grid" id="memory-stats">
            <div class="storage-cell"><div class="storage-label">正在读取内存</div><div class="storage-value">—</div></div>
          </div>
          <div class="form-actions mt-8">
            <button class="btn btn-ghost btn-sm" id="refresh-memory">${icon('refresh', 14)}刷新内存</button>
            <button class="btn btn-outline btn-sm" id="trim-memory">${icon('sparkles', 14)}释放内存</button>
          </div>

          <div class="toggle-row mt-16">
            <div class="toggle-copy">
              <div class="toggle-title">低内存模式</div>
              <div class="toggle-desc">更小的上下文窗口、更少的并行工具与更短的缓存保留；适合 4–6GB 内存手机。</div>
            </div>
            <button class="switch ${settings.mobile?.lowMemoryMode !== false ? 'on' : ''}" id="mobile-low-memory" role="switch" aria-checked="${settings.mobile?.lowMemoryMode !== false}"></button>
          </div>
          <div class="toggle-row">
            <div class="toggle-copy">
              <div class="toggle-title">移动端命令保护</div>
              <div class="toggle-desc">拦截删除主目录、格式化磁盘、远程脚本管道执行等高风险命令；路径仍限制在当前工作区。</div>
            </div>
            <button class="switch ${settings.mobile?.commandConfirm !== false ? 'on' : ''}" id="mobile-command-confirm" role="switch" aria-checked="${settings.mobile?.commandConfirm !== false}"></button>
          </div>
          <div class="toggle-row">
            <div class="toggle-copy">
              <div class="toggle-title">允许命令联网</div>
              <div class="toggle-desc">关闭后 run_command 中的 curl/fetch 会被拒绝；AI API、搜索和网页阅读不受影响。</div>
            </div>
            <button class="switch ${settings.mobile?.allowNetwork !== false ? 'on' : ''}" id="mobile-allow-network" role="switch" aria-checked="${settings.mobile?.allowNetwork !== false}"></button>
          </div>

          <div class="form-grid mt-16">
            <label class="field"><span class="field-label">上传上限（MB）</span>
              <input class="input" id="mobile-max-upload" type="number" min="1" max="100" value="${Number(settings.mobile?.maxUploadMB) || 8}" />
            </label>
            <label class="field"><span class="field-label">创作产物保留（天）</span>
              <input class="input" id="mobile-studio-days" type="number" min="0" max="3650" value="${Number(settings.mobile?.retention?.studioDays) || 0}" />
            </label>
            <label class="field"><span class="field-label">总占用上限（MB，0=不限）</span>
              <input class="input" id="mobile-max-total" type="number" min="0" max="1048576" value="${Number(settings.mobile?.retention?.maxTotalMB) || 0}" />
            </label>
            <label class="field"><span class="field-label">工作区 uploads 保留（天）</span>
              <input class="input" id="mobile-upload-days" type="number" min="0" max="3650" value="${Number(settings.mobile?.retention?.workspaceDays) || 0}" />
            </label>
          </div>
          <div class="toggle-row mt-8">
            <div class="toggle-copy">
              <div class="toggle-title">自动清理旧产物</div>
              <div class="toggle-desc">启动时按上面的保留天数清理 Studio 产物、旧 uploads 与孤立缓存；不删除对话和当前工作区。</div>
            </div>
            <button class="switch ${settings.mobile?.retention?.autoClean !== true ? '' : 'on'}" id="mobile-auto-clean" role="switch" aria-checked="${settings.mobile?.retention?.autoClean === true}"></button>
          </div>
          <div class="form-actions mt-8">
            <button class="btn btn-outline btn-sm" id="mobile-clean-studio">清理旧 Studio 产物</button>
            <button class="btn btn-outline btn-sm" id="mobile-clean-uploads">清理旧 uploads</button>
          </div>
          <p class="mini mt-8" id="mobile-storage-device"></p>
          <p class="mini mt-8">后台运行需要 Android 前台服务与通知权限；如果系统仍杀掉进程，请在系统设置中允许本应用/ Termux 不受电池优化限制。</p>
        </section>

        <section class="settings-section" id="settings-interface">
          <div class="settings-section-head"><div><h2>界面</h2></div></div>
          <div class="toggle-row">
            <div class="toggle-copy">
              <div class="toggle-title">外观</div>
              <div class="toggle-desc">浅色适合白天；夜间降低亮度，适合暗光环境；跟随系统会随操作系统自动切换。</div>
            </div>
            <div class="segmented" id="ui-theme" role="group" aria-label="外观">
              ${['light', 'dark', 'system'].map((key) => `
                <button type="button" data-theme-pref="${key}" class="${themePref === key ? 'active' : ''}" aria-pressed="${themePref === key}">${THEME_LABELS[key]}</button>
              `).join('')}
            </div>
          </div>
          <div class="toggle-row">
            <div class="toggle-copy">
              <div class="toggle-title">「工作」分组可折叠</div>
              <div class="toggle-desc">关闭时侧边栏「工作」始终展开；开启后可点击分组标题折叠。「创作」分组默认折叠。</div>
            </div>
            <button class="switch ${settings.ui?.workGroupCollapsible ? 'on' : ''}" id="ui-work-collapsible" role="switch" aria-checked="${Boolean(settings.ui?.workGroupCollapsible)}"></button>
          </div>
        </section>

        <section class="settings-section" id="settings-notifications">
          <div class="settings-section-head"><div><h2>通知</h2></div></div>
          <div class="toggle-row">
            <div class="toggle-copy">
              <div class="toggle-title">插件配置推荐</div>
              <div class="toggle-desc">AI 搜索插件时，如果最匹配的插件尚未配置或尚未添加，右下角会弹窗推荐你去配置。</div>
            </div>
            <button class="switch ${settings.notifications?.pluginRecommend !== false ? 'on' : ''}" data-toggle="pluginRecommend" role="switch" aria-checked="${settings.notifications?.pluginRecommend !== false}"></button>
          </div>
          <div class="toggle-row">
            <div class="toggle-copy"><div class="toggle-title">任务通知</div></div>
            <button class="switch ${settings.notifications?.enabled ? 'on' : ''}" data-toggle="enabled" role="switch" aria-checked="${Boolean(settings.notifications?.enabled)}"></button>
          </div>
          <div class="toggle-row">
            <div class="toggle-copy"><div class="toggle-title">每日概览</div></div>
            <button class="switch ${settings.notifications?.dailyDigest ? 'on' : ''}" data-toggle="dailyDigest" role="switch" aria-checked="${Boolean(settings.notifications?.dailyDigest)}"></button>
          </div>
          <div class="toggle-row">
            <div class="toggle-copy"><div class="toggle-title">桌面通知</div></div>
            <button class="switch ${settings.notifications?.desktop ? 'on' : ''}" data-toggle="desktop" role="switch" aria-checked="${Boolean(settings.notifications?.desktop)}"></button>
          </div>
          <div class="form-actions mt-16">
            <button class="btn btn-outline btn-sm" id="request-notification">请求权限</button>
            <button class="btn btn-ghost btn-sm" id="test-notification">测试</button>
            <span class="mini" id="notification-permission">${notificationPermissionText()}</span>
          </div>
        </section>

        <section class="settings-section" id="settings-context">
          <div class="settings-section-head"><div><h2>上下文与工具预算</h2></div></div>
          <div class="form-grid">
            <label class="field"><span class="field-label">历史消息数</span><input class="input" id="context-history" type="number" min="6" max="100" value="${Number(settings.context?.maxHistory || 40)}" /></label>
            <label class="field"><span class="field-label">Temperature</span><input class="input" id="context-temp" type="number" min="0" max="2" step="0.1" value="${Number(settings.context?.temperature ?? 0.7)}" /></label>
            <label class="field"><span class="field-label">最大上下文（tokens）</span><input class="input input-code" id="context-max" type="number" min="4000" max="10000000" step="1000" value="${Number(settings.context?.maxContext || 1000000)}" /></label>
            <label class="field"><span class="field-label">快满阈值</span><input class="input" value="90%" disabled /></label>
            <div class="field field-full"><span class="field-label">上下文快满时（超过 90%）</span>
              <select class="input" id="context-overflow">
                <option value="stop" ${settings.context?.contextOverflow === 'stop' ? 'selected' : ''}>终止对话</option>
                <option value="compress" ${!settings.context?.contextOverflow || settings.context?.contextOverflow === 'compress' ? 'selected' : ''}>压缩上下文（结构化摘要）</option>
                <option value="search" ${settings.context?.contextOverflow === 'search' ? 'selected' : ''}>搜索式上下文（摘要 + search_dialog）</option>
              </select>
            </div>
            <div class="field field-full"><span class="field-label">思考难度</span>
              <div class="segmented" id="context-thinking">
                <button type="button" data-thinking="fast" class="${settings.context?.thinking === 'fast' ? 'active' : ''}">快速</button>
                <button type="button" data-thinking="standard" class="${!settings.context?.thinking || settings.context?.thinking === 'standard' ? 'active' : ''}">标准</button>
                <button type="button" data-thinking="deep" class="${settings.context?.thinking === 'deep' ? 'active' : ''}">极致</button>
              </div>
            </div>
            <div class="field field-full">
              <span class="field-label">工具调用挡位</span>
              <div class="round-grid">
                <label class="round-field"><span>快速</span><input class="input" id="context-tools-fast" type="number" min="2" max="200" value="${Number(settings.context?.toolRounds?.fast || 12)}" /><small>默认 12 轮</small></label>
                <label class="round-field"><span>标准</span><input class="input" id="context-tools-standard" type="number" min="4" max="200" value="${Number(settings.context?.toolRounds?.standard || 40)}" /><small>默认 40 轮</small></label>
                <label class="round-field"><span>极致</span><input class="input" id="context-tools-deep" type="number" min="4" max="300" value="${Number(settings.context?.toolRounds?.deep || 80)}" /><small>默认 80 轮</small></label>
              </div>
              <p class="mini mt-8">每次工具调用计 1 轮，同一回合并行多个工具分别计数；send_file 不占用轮数。AI 会在对话开始时得知本轮上限。</p>
            </div>
            <div class="field field-full">
              <span class="field-label">创作模式工具调用</span>
              <div class="round-grid">
                <label class="round-field"><span>PPT</span><input class="input" id="context-tools-ppt" type="number" min="8" max="300" value="${Number(settings.context?.modeToolRounds?.ppt || 80)}" /><small>默认 80 轮</small></label>
                <label class="round-field"><span>文档</span><input class="input" id="context-tools-docs" type="number" min="8" max="300" value="${Number(settings.context?.modeToolRounds?.docs || 60)}" /><small>默认 60 轮</small></label>
                <label class="round-field"><span>深度研究</span><input class="input" id="context-tools-research" type="number" min="8" max="300" value="${Number(settings.context?.modeToolRounds?.research || 80)}" /><small>默认 80 轮</small></label>
              </div>
              <p class="mini mt-8">PPT、文档、深度研究使用独立预算，并禁用「快速」挡位；仍可选择标准或极致。</p>
            </div>
          </div>
          <p class="mini mt-8">最大上下文默认 1,000,000 tokens（1M）；提供商列表里单独填写的「上下文窗口」优先。超过 90% 即视为快满：<b>终止对话</b>会停止调用模型；<b>压缩上下文</b>会生成 Objective、Requirements、Decisions、Work State、Completed、Active、Blocked、Next Move、Relevant Files、Important Context 结构化摘要；<b>搜索式上下文</b>在摘要基础上把历史按段落归档，并提供 search_dialog 工具检索旧细节。</p>
          <p class="mini mt-8">工具预算每执行 10 次会在系统提示词中自动更新剩余次数；send_file 不占用次数，预算用尽后仍可发送文件。</p>
        </section>

        <section class="settings-section" id="settings-about">
          <div class="settings-section-head"><div><h2>关于</h2></div></div>
          <div class="settings-about">
            <div class="about-cell"><div class="about-label">版本</div><div class="about-value">${esc(state.bootstrap?.version || '')}</div></div>
            <div class="about-cell"><div class="about-label">平台</div><div class="about-value">${esc(state.bootstrap?.platform || '')}</div></div>
            <div class="about-cell"><div class="about-label">数据</div><div class="about-value">${esc(state.bootstrap?.paths?.data || '')}</div></div>
            <div class="about-cell"><div class="about-label">工作区</div><div class="about-value">${esc(state.bootstrap?.paths?.workspaceRoot || '')}</div></div>
          </div>
          <div class="form-actions mt-16">
            <button class="btn btn-ghost btn-sm" id="reload-app">${icon('refresh', 14)}重新加载</button>
          </div>
        </section>

        <div class="save-bar">
          <span class="save-note" id="save-state">${dirty ? '有未保存的修改' : '已保存'}</span>
          <div class="form-actions">
            <button class="btn btn-outline" id="reset-settings">放弃修改</button>
            <button class="btn" id="save-settings">保存</button>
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

  /* search settings */
  const searchProviderSelect = document.getElementById('search-provider');
  const searxngFields = document.getElementById('search-searxng-fields');
  searchProviderSelect?.addEventListener('change', () => {
    if (searxngFields) searxngFields.style.display = searchProviderSelect.value === 'searxng' ? '' : 'none';
  });
  const fallbackSwitch = document.getElementById('search-fallback-bing');
  fallbackSwitch?.addEventListener('click', () => {
    fallbackBing = !fallbackBing;
    fallbackSwitch.classList.toggle('on', fallbackBing);
    fallbackSwitch.setAttribute('aria-checked', String(fallbackBing));
    dirty = true;
    updateDirty();
  });

  /* notifications toggles */
  document.querySelectorAll('[data-toggle]').forEach((btn) => btn.addEventListener('click', async () => {
    const key = btn.dataset.toggle;
    const next = !btn.classList.contains('on');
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

  document.querySelectorAll('#mobile-low-memory, #mobile-command-confirm, #mobile-allow-network, #mobile-auto-clean').forEach((btn) => btn.addEventListener('click', () => {
    const next = !btn.classList.contains('on');
    btn.classList.toggle('on', next);
    btn.setAttribute('aria-checked', String(next));
    dirty = true;
    updateDirty();
  }));

  document.querySelectorAll('#context-thinking button').forEach((btn) => btn.addEventListener('click', () => {
    settings.context = settings.context || {};
    settings.context.thinking = btn.dataset.thinking;
    document.querySelectorAll('#context-thinking button').forEach((b) => b.classList.toggle('active', b === btn));
    dirty = true;
    updateDirty();
  }));

  document.getElementById('context-overflow')?.addEventListener('change', (event) => {
    settings.context = settings.context || {};
    settings.context.contextOverflow = event.target.value;
    dirty = true;
    updateDirty();
  });

  document.getElementById('ui-work-collapsible')?.addEventListener('click', (event) => {
    const btn = event.currentTarget;
    settings.ui = settings.ui || {};
    settings.ui.workGroupCollapsible = !settings.ui.workGroupCollapsible;
    btn.classList.toggle('on', settings.ui.workGroupCollapsible);
    btn.setAttribute('aria-checked', String(settings.ui.workGroupCollapsible));
    dirty = true;
    updateDirty();
  });

  document.querySelectorAll('#ui-theme [data-theme-pref]').forEach((btn) => btn.addEventListener('click', async () => {
    const nextTheme = normalizeTheme(btn.dataset.themePref);
    if (nextTheme === themePref) return;
    const previousTheme = themePref;
    themePref = nextTheme;
    settings.ui = settings.ui || {};
    settings.ui.theme = themePref;
    state.settings.ui = { ...(state.settings.ui || {}), theme: themePref };
    document.querySelectorAll('#ui-theme [data-theme-pref]').forEach((item) => {
      const active = item === btn;
      item.classList.toggle('active', active);
      item.setAttribute('aria-pressed', String(active));
    });
    applyTheme(themePref, { persist: true });
    try {
      const data = await api('/api/settings', { method: 'PUT', body: { ui: { theme: themePref } } });
      settings.ui = { ...settings.ui, ...(data.settings.ui || {}) };
      state.settings.ui = { ...(state.settings.ui || {}), ...(data.settings.ui || {}) };
    } catch (err) {
      themePref = previousTheme;
      settings.ui.theme = previousTheme;
      state.settings.ui = { ...(state.settings.ui || {}), theme: previousTheme };
      document.querySelectorAll('#ui-theme [data-theme-pref]').forEach((item) => {
        const active = item.dataset.themePref === previousTheme;
        item.classList.toggle('active', active);
        item.setAttribute('aria-pressed', String(active));
      });
      applyTheme(previousTheme, { persist: true });
      toast(`外观保存失败：${err.message}`, { type: 'error' });
    }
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

  /* storage */
  let storage = null;
  async function refreshStorage() {
    try {
      storage = await api('/api/storage?force=1');
      renderStorage();
    } catch (err) {
      const root = document.getElementById('storage-stats');
      if (root) root.innerHTML = `<div class="storage-cell"><div class="storage-label">统计失败</div><div class="storage-value">${esc(err.message)}</div></div>`;
    }
  }

  function renderStorage() {
    const root = document.getElementById('storage-stats');
    if (!root || !storage) return;
    const cells = [
      ['聊天记录', storage.history?.bytes, `${fmtNumber(storage.history?.conversations)} 个对话`],
      ['对话工作区', storage.workspaces?.bytes, `${fmtNumber(storage.workspaces?.count)} 个工作区 · ${fmtNumber(storage.workspaces?.files)} 个文件`],
      ['创作产物', storage.studio?.bytes, `${fmtNumber(storage.studio?.files)} 个文件`],
      ['可清理缓存', storage.workspaces?.orphanBytes, `${fmtNumber(storage.workspaces?.orphanCount)} 个残留工作区`],
      ['断点记录', storage.runs?.bytes, `${fmtNumber(storage.runs?.files)} 个文件`]
    ];
    root.innerHTML = cells.map(([label, bytes, note]) => `
      <div class="storage-cell">
        <div class="storage-label">${esc(label)}</div>
        <div class="storage-value">${fmtBytes(bytes)}</div>
        <div class="storage-note">${esc(note)}</div>
      </div>`).join('');
    const totalEl = document.getElementById('storage-total');
    if (totalEl) totalEl.textContent = fmtBytes(storage.totalBytes);
    const cacheDesc = document.getElementById('storage-cache-desc');
    if (cacheDesc) {
      cacheDesc.textContent = `删除已删除对话的残留工作区、无效会话缓存和临时目录，本次预计可释放 ${fmtBytes(storage.workspaces?.orphanBytes)}。不影响当前对话。`;
    }
    const deviceEl = document.getElementById('mobile-storage-device');
    if (deviceEl && storage.device) {
      deviceEl.textContent = `设备存储：剩余 ${fmtBytes(storage.device.freeBytes)} / 共 ${fmtBytes(storage.device.totalBytes)}；应用占用 ${fmtBytes(storage.totalBytes)}。`;
    }
  }

  let memory = null;
  async function refreshMemory() {
    try {
      memory = await api('/api/memory');
      renderMemory();
    } catch (err) {
      const root = document.getElementById('memory-stats');
      if (root) root.innerHTML = `<div class="storage-cell"><div class="storage-label">读取失败</div><div class="storage-value">${esc(err.message)}</div></div>`;
    }
  }

  function renderMemory() {
    const root = document.getElementById('memory-stats');
    if (!root || !memory) return;
    const heapPercent = memory.heapLimitMB ? Math.round((memory.heapUsed / (memory.heapLimitMB * 1024 * 1024)) * 100) : 0;
    const cells = [
      ['Node 内存', fmtBytes(memory.rss), `堆 ${fmtBytes(memory.heapUsed)} / ${memory.heapLimitMB ? `${memory.heapLimitMB} MB` : '—'}（${heapPercent}%）`],
      ['活跃生成', `${fmtNumber(memory.activeRuns)} 个`, `${fmtNumber(memory.sseClients)} 个连接 · ${fmtNumber(memory.bufferedEvents)} 条缓冲事件`],
      ['设备内存', memory.freeSystemMem ? fmtBytes(memory.freeSystemMem) : '—', memory.totalSystemMem ? `共 ${fmtBytes(memory.totalSystemMem)}` : '系统内存'],
      ['低内存模式', memory.lowMemoryMode ? '已开启' : '已关闭', `事件上限 ${fmtNumber(memory.eventCap)} 条`]
    ];
    root.innerHTML = cells.map(([label, value, note]) => `
      <div class="storage-cell">
        <div class="storage-label">${esc(label)}</div>
        <div class="storage-value">${esc(value)}</div>
        <div class="storage-note">${esc(note)}</div>
      </div>`).join('');
  }

  document.getElementById('refresh-storage')?.addEventListener('click', refreshStorage);

  document.getElementById('storage-clean-cache')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: '清理缓存',
      message: `将删除孤立工作区、无效会话缓存和临时目录，预计释放 ${fmtBytes(storage?.workspaces?.orphanBytes || 0)}。当前对话与其工作区不会受影响。`,
      confirmLabel: '清理'
    });
    if (!ok) return;
    const btn = document.getElementById('storage-clean-cache');
    if (btn) btn.disabled = true;
    try {
      const data = await api('/api/storage/clean', { method: 'POST', body: { scope: 'cache' } });
      storage = data.storage;
      renderStorage();
      toast(`缓存已清理，释放 ${fmtBytes(data.freedBytes)}`, { type: 'success' });
    } catch (err) {
      toast(`清理失败：${err.message}`, { type: 'error' });
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  document.getElementById('storage-clear-history')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: '清空聊天记录',
      message: '所有对话消息与索引会被删除，工作区中的文件会保留。此操作不可撤销。',
      confirmLabel: '清空记录',
      danger: true
    });
    if (!ok) return;
    const btn = document.getElementById('storage-clear-history');
    if (btn) btn.disabled = true;
    try {
      const data = await api('/api/storage/clean', { method: 'POST', body: { scope: 'history' } });
      storage = data.storage;
      renderStorage();
      state.conversations = [];
      state.currentConversation = null;
      ctx.refreshHistory?.();
      toast(`聊天记录已清空，释放 ${fmtBytes(data.freedBytes)}`, { type: 'success' });
    } catch (err) {
      toast(`清空失败：${err.message}`, { type: 'error' });
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  refreshStorage();
  refreshMemory();

  document.getElementById('refresh-memory')?.addEventListener('click', refreshMemory);

  document.getElementById('trim-memory')?.addEventListener('click', async () => {
    const btn = document.getElementById('trim-memory');
    if (btn) btn.disabled = true;
    try {
      const data = await api('/api/memory/trim', { method: 'POST', body: { keepRunning: true } });
      memory = await api('/api/memory');
      renderMemory();
      toast(`内存已整理，释放约 ${fmtBytes(data.freedBytes || 0)}`, { type: 'success' });
    } catch (err) {
      toast(`整理失败：${err.message}`, { type: 'error' });
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  async function cleanMobileArtifacts(scope, daysId) {
    const days = Number(document.getElementById(daysId)?.value) || 0;
    if (!days) {
      toast('请先填写保留天数（0 表示不清理）', { type: 'default' });
      return;
    }
    const ok = await confirmDialog({
      title: '清理旧文件',
      message: `将删除超过 ${days} 天的${scope === 'studio' ? ' Studio 产物' : '工作区 uploads'}。当前对话与工作区文件不受影响。`,
      confirmLabel: '清理'
    });
    if (!ok) return;
    try {
      const data = await api('/api/storage/clean', { method: 'POST', body: { scope, days } });
      storage = data.storage;
      renderStorage();
      toast(`已清理，释放 ${fmtBytes(data.freedBytes || 0)}`, { type: 'success' });
    } catch (err) {
      toast(`清理失败：${err.message}`, { type: 'error' });
    }
  }

  document.getElementById('mobile-clean-studio')?.addEventListener('click', () => cleanMobileArtifacts('studio', 'mobile-studio-days'));
  document.getElementById('mobile-clean-uploads')?.addEventListener('click', () => cleanMobileArtifacts('uploads', 'mobile-upload-days'));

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
      contextWindow: 0,
      note: ''
    });
  });

  document.getElementById('open-provider-presets')?.addEventListener('click', openProviderPresetsModal);
  document.getElementById('open-provider-presets-2')?.addEventListener('click', openProviderPresetsModal);

  function openProviderPresetsModal() {
    openModal({
      title: '快速添加提供商',
      wide: true,
      body: `<div class="preset-picker">
        <div class="preset-search-wrap">
          ${icon('search', 16)}
          <input class="input preset-search" id="preset-search" placeholder="搜索服务、Base URL 或模型，例如 OpenCode Go / Pi / Claude / DeepSeek" autocomplete="off" />
        </div>
        <div class="preset-category-bar" id="preset-categories">
          ${PRESET_CATEGORIES.map((category) => `<button type="button" class="preset-chip ${category === '全部' ? 'active' : ''}" data-preset-category="${esc(category)}">${esc(category)}</button>`).join('')}
        </div>
        <div class="preset-grid" id="preset-grid"></div>
        <p class="mini preset-foot">预设只填好 Base URL、初始模型与备注；API Key 只保存在本机 <code>data/settings.json</code>。添加后点「测试连接」可拉取该账号真正可用的模型列表。</p>
      </div>`,
      onMount: (overlay) => {
        let category = '全部';
        const grid = overlay.querySelector('#preset-grid');
        const searchInput = overlay.querySelector('#preset-search');
        const render = () => {
          const needle = searchInput.value.trim().toLowerCase();
          const items = PROVIDER_PRESETS.filter((preset) => {
            if (category !== '全部' && preset.category !== category) return false;
            if (!needle) return true;
            return [preset.name, preset.category, preset.description, preset.baseUrl, preset.model, ...(preset.models || [])]
              .join(' ')
              .toLowerCase()
              .includes(needle);
          });
          grid.innerHTML = items.length
            ? items.map(presetCardHtml).join('')
            : `<div class="empty-inline preset-empty">没有匹配的提供商，换个关键词试试。</div>`;
          grid.querySelectorAll('[data-preset-id]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const preset = PROVIDER_PRESETS.find((item) => item.id === btn.dataset.presetId);
              if (!preset) return;
              closeModal();
              applyProviderPreset(preset);
            });
          });
        };
        searchInput.addEventListener('input', render);
        overlay.querySelectorAll('[data-preset-category]').forEach((btn) => {
          btn.addEventListener('click', () => {
            category = btn.dataset.presetCategory || '全部';
            overlay.querySelectorAll('[data-preset-category]').forEach((item) => item.classList.toggle('active', item === btn));
            render();
          });
        });
        render();
        searchInput.focus();
      }
    });
  }

  function applyProviderPreset(preset) {
    editingId = '__new__';
    renderProviderEditor({
      id: `custom-${Date.now().toString(36)}`,
      name: preset.name,
      type: 'openai',
      baseUrl: preset.baseUrl,
      apiKey: '',
      hasKey: false,
      model: preset.model,
      models: [...(preset.models || [])],
      imageModel: preset.imageModel || '',
      contextWindow: preset.contextWindow || 0,
      note: preset.note || '',
      keyPlaceholder: preset.keyPlaceholder || 'sk-...'
    });
    document.getElementById('provider-editor-root')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    toast(`已选择「${preset.name}」，填入 API Key 后保存`, { type: 'default' });
  }

  function renderProviders() {
    const list = document.getElementById('provider-list');
    if (!list) return;
    list.innerHTML = settings.providers.map((provider) => {
      const active = provider.id === settings.activeProviderId;
      return `<div class="provider-row">
        <div class="provider-info">
          <div class="provider-name">${esc(provider.name)} ${active ? badge('默认', 'mint') : ''} ${provider.hasKey ? '' : badge('缺少 Key', 'ochre')}</div>
          <div class="provider-url">${esc(provider.baseUrl || '')}</div>
          <div class="provider-models">${esc(provider.model || '未设置模型')}${provider.models?.length > 1 ? ` · ${provider.models.length} 个模型` : ''}${provider.imageModel ? ` · 图片 ${provider.imageModel}` : ''}</div>
        </div>
        <div class="provider-actions">
          <button class="btn btn-outline btn-sm" data-provider-edit="${esc(provider.id)}">编辑</button>
          ${active ? '' : `<button class="btn btn-ghost btn-sm" data-provider-default="${esc(provider.id)}">设为默认</button>`}
          <button class="icon-btn" data-provider-del="${esc(provider.id)}" title="删除提供商" aria-label="删除提供商">${icon('trash', 15)}</button>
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
        settings.activeProviderId = next?.id || '';
        settings.activeModel = next?.model || '';
      }
      if (editingId === provider.id) closeEditor();
      await persistProviders('提供商已删除');
    }));
  }

  function renderProviderEditor(provider) {
    const isNew = editingId === '__new__';
    const root = document.getElementById('provider-editor-root');
    root.innerHTML = `<div class="provider-editor">
      <h3>${isNew ? '添加提供商' : `编辑 · ${esc(provider.name)}`}</h3>
      <div class="form-grid">
        <label class="field"><span class="field-label">显示名称</span><input class="input" id="provider-name" value="${esc(provider.name)}" placeholder="名称" /></label>
        <label class="field"><span class="field-label">类型</span><input class="input" value="OpenAI 兼容" disabled /></label>
        <label class="field field-full"><span class="field-label">Base URL</span><input class="input input-code" id="provider-base" value="${esc(provider.baseUrl || '')}" placeholder="https://api.openai.com/v1" /></label>
        <label class="field field-full"><span class="field-label">API Key</span><input class="input input-code" id="provider-key" type="password" placeholder="${provider.hasKey ? '已保存，留空保持不变' : esc(provider.keyPlaceholder || 'sk-...')}" /></label>
        <label class="field"><span class="field-label">默认文本模型</span><input class="input input-code" id="provider-model" value="${esc(provider.model || '')}" placeholder="gpt-4.1-mini" /></label>
        <label class="field"><span class="field-label">图片模型</span><input class="input input-code" id="provider-image-model" value="${esc(provider.imageModel || '')}" placeholder="gpt-image-1" /></label>
        <label class="field"><span class="field-label">上下文窗口（tokens，可选）</span><input class="input input-code" id="provider-context-window" type="number" min="0" step="1000" value="${Number(provider.contextWindow) > 0 ? Number(provider.contextWindow) : ''}" placeholder="留空使用全局最大上下文（默认 1M）" /></label>
        <label class="field field-full"><span class="field-label">可选模型（每行一个）</span><textarea class="input input-code" id="provider-models" rows="4" placeholder="gpt-4.1&#10;gpt-4.1-mini">${esc((provider.models || []).join('\n'))}</textarea></label>
        <label class="field field-full"><span class="field-label">备注</span><input class="input" id="provider-note" value="${esc(provider.note || '')}" placeholder="可选" /></label>
        ${provider.hasKey ? `<label class="field field-full"><span class="check-inline"><input type="checkbox" id="provider-clear-key" /> 清除已保存的 API Key</span></label>` : ''}
      </div>
      <div class="form-actions mt-16">
        <button class="btn" id="provider-save">${isNew ? '保存' : '保存更改'}</button>
        <button class="btn btn-outline" id="provider-test">测试连接</button>
        <button class="btn btn-ghost" id="provider-cancel">取消</button>
        <span class="mini" id="provider-test-status"></span>
      </div>
    </div>`;
    document.getElementById('provider-cancel')?.addEventListener('click', () => { closeEditor(); editingId = null; });
    document.getElementById('provider-save')?.addEventListener('click', async () => {
      const name = document.getElementById('provider-name').value.trim();
      const baseUrl = document.getElementById('provider-base').value.trim();
      const apiKey = document.getElementById('provider-key').value.trim();
      const model = document.getElementById('provider-model').value.trim();
      const imageModel = document.getElementById('provider-image-model').value.trim();
      const contextWindow = Math.max(0, Number(document.getElementById('provider-context-window').value) || 0);
      const models = document.getElementById('provider-models').value.split('\n').map((line) => line.trim()).filter(Boolean);
      const clearKey = document.getElementById('provider-clear-key')?.checked;
      if (!name) { toast('请填写显示名称', { type: 'error' }); return; }
      if (!baseUrl) { toast('请填写 Base URL', { type: 'error' }); return; }
      if (model && !models.includes(model)) models.unshift(model);
      const updated = {
        ...provider,
        id: provider.id,
        name,
        type: 'openai',
        baseUrl,
        apiKey,
        model: model || models[0] || '',
        models: models.length ? models : (model ? [model] : []),
        imageModel,
        contextWindow,
        note: document.getElementById('provider-note').value.trim(),
        clearApiKey: clearKey || undefined
      };
      const index = settings.providers.findIndex((p) => p.id === provider.id);
      if (index >= 0) settings.providers[index] = updated;
      else settings.providers.push(updated);
      if (settings.activeProviderId === updated.id || !settings.activeProviderId) {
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
      status.textContent = '连接中';
      try {
        const providerPayload = {
          ...provider,
          name: document.getElementById('provider-name').value.trim(),
          type: 'openai',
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
        status.textContent = `连接成功 · ${models.length} 个模型`;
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
          fallbackBing,
          searxngUrl: document.getElementById('search-url').value.trim(),
          apiKey: document.getElementById('search-key').value.trim() || settings.search?.apiKey || ''
        },
        notifications: settings.notifications,
        mobile: {
          lowMemoryMode: document.getElementById('mobile-low-memory')?.classList.contains('on') ?? settings.mobile?.lowMemoryMode,
          commandConfirm: document.getElementById('mobile-command-confirm')?.classList.contains('on') ?? settings.mobile?.commandConfirm,
          allowNetwork: document.getElementById('mobile-allow-network')?.classList.contains('on') ?? settings.mobile?.allowNetwork,
          maxUploadMB: clamp(Number(document.getElementById('mobile-max-upload').value) || 8, 1, 100),
          retention: {
            studioDays: clamp(Number(document.getElementById('mobile-studio-days').value) || 0, 0, 3650),
            workspaceDays: clamp(Number(document.getElementById('mobile-upload-days').value) || 0, 0, 3650),
            maxTotalMB: clamp(Number(document.getElementById('mobile-max-total').value) || 0, 0, 1048576),
            autoClean: document.getElementById('mobile-auto-clean')?.classList.contains('on') ?? settings.mobile?.retention?.autoClean
          }
        },
        ui: {
          workGroupCollapsible: Boolean(settings.ui?.workGroupCollapsible),
          theme: normalizeTheme(themePref)
        },
        context: {
          maxHistory: clamp(Number(document.getElementById('context-history').value) || 40, 6, 100),
          maxContext: clamp(Number(document.getElementById('context-max').value) || 1000000, 4000, 10000000),
          contextOverflow: document.getElementById('context-overflow').value || 'compress',
          temperature: clamp(Number(document.getElementById('context-temp').value), 0, 2),
          thinking: settings.context?.thinking || 'standard',
          toolRounds: {
            fast: clamp(Number(document.getElementById('context-tools-fast').value) || 12, 2, 200),
            standard: clamp(Number(document.getElementById('context-tools-standard').value) || 40, 4, 200),
            deep: clamp(Number(document.getElementById('context-tools-deep').value) || 80, 4, 300)
          },
          modeToolRounds: {
            ppt: clamp(Number(document.getElementById('context-tools-ppt').value) || 80, 8, 300),
            docs: clamp(Number(document.getElementById('context-tools-docs').value) || 60, 8, 300),
            research: clamp(Number(document.getElementById('context-tools-research').value) || 80, 8, 300)
          }
        },
        providers: settings.providers.map(providerPayload),
        activeProviderId: settings.activeProviderId,
        activeModel: settings.activeModel
      };
      const data = await api('/api/settings', { method: 'PUT', body: payload });
      state.settings = data.settings;
      settings = { ...settings, ...data.settings };
      themePref = normalizeTheme(data.settings.ui?.theme);
      applyTheme(themePref, { persist: true });
      state.draft.providerId = data.settings.activeProviderId;
      state.draft.model = data.settings.activeModel;
      state.draft.thinking = data.settings.context?.thinking || 'standard';
      document.getElementById('workspace-root').value = data.settings.workspaceRoot;
      document.getElementById('workspace-hint').textContent = data.settings.workspaceRoot;
      document.getElementById('search-key').value = '';
      document.getElementById('search-key').placeholder = data.settings.search?.apiKey ? '已保存' : '无需填写';
      document.getElementById('notification-permission').textContent = notificationPermissionText();
      dirty = false;
      updateDirty();
      refreshMemory();
      window.dispatchEvent(new CustomEvent('cuti:settings-saved'));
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
    if (stateEl) stateEl.textContent = dirty ? '有未保存的修改' : '已保存';
    const top = document.getElementById('save-settings-top');
    if (top) top.textContent = dirty ? '保存设置 *' : '保存设置';
    const topNote = document.getElementById('save-state-top');
    if (topNote) topNote.textContent = dirty ? '未保存' : '';
  }

  return () => {
    if (observer) observer.disconnect();
    closeModal();
  };
}

function presetCardHtml(preset) {
  let host = preset.baseUrl;
  try { host = new URL(preset.baseUrl).host; } catch { /* keep raw */ }
  const glyph = preset.name.replace(/[^A-Za-z0-9\u4e00-\u9fa5]/g, '').slice(0, 2).toUpperCase() || 'AI';
  return `<button type="button" class="preset-card" data-preset-id="${esc(preset.id)}">
    <span class="preset-glyph">${esc(glyph)}</span>
    <span class="preset-card-body">
      <span class="preset-card-head"><strong>${esc(preset.name)}</strong><span class="preset-tag">${esc(preset.category)}</span></span>
      <span class="preset-card-desc">${esc(preset.description)}</span>
      <span class="preset-card-meta"><span>${esc(host)}</span><span>${esc(preset.model || '默认模型')}</span></span>
    </span>
    <span class="preset-card-arrow">${icon('arrow-up-right', 15)}</span>
  </button>`;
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
