# CutiAIBrowser

把任意 **OpenAI 兼容 API** 变成你的本地 AI 工作台：对话、搜索、命令执行、文件工作区、任务、插件、PPT、深度研究、文档与图片生成，全部在浏览器里完成。

- **零 npm 依赖**：只需要 Node.js 20+，`npm start` 即启动，不需要构建。
- **本地优先**：对话、工作区文件、插件配置、用量数据都保存在本机；API Key 不会上传到 CutiAIBrowser 的服务器（它没有服务器）。
- **每个对话一个工作区**：AI 可以真正读写文件、运行 Python / PowerShell / Java 等命令、调用插件，并把结果留在磁盘上。
- **安静的界面**：暖白纸感、柔和圆角、充足留白，长文阅读优先；没有多余的说明与装饰。

> 本项目是独立开源实现，界面与交互均为自有设计。

---

## 快速开始

环境要求：

- Node.js **20 或更高**（推荐 22/24）
- Python 3（推荐；命令执行工具默认优先使用 Python，PowerShell / Java / Node 等按需安装；PPT Master 需要 Python 3.10–3.14）
- Windows / macOS / Linux

```powershell
# 在项目目录
npm start
```

Windows 也可以直接双击 `start.bat`。

默认地址：**http://127.0.0.1:3210**

启动时会自动打开浏览器。若不想自动打开：

```powershell
$env:CUTI_NO_OPEN="1"; npm start
```

换端口：

```powershell
$env:PORT="3211"; npm start
```

首次打开如果没有可用提供商，请先在 **设置 → API** 添加一个 OpenAI 兼容端点。内置的本地模板能力已移除，所有回答都由你配置的模型生成。

### 支持的提供商

任何实现 OpenAI `chat/completions` 协议的端点都可以使用：

| 服务 | Base URL 示例 |
| --- | --- |
| OpenAI | `https://api.openai.com/v1` |
| Moonshot / Kimi | `https://api.moonshot.cn/v1` |
| DeepSeek | `https://api.deepseek.com/v1` |
| OpenRouter | `https://openrouter.ai/api/v1` |
| SiliconFlow | `https://api.siliconflow.cn/v1` |
| Groq | `https://api.groq.com/openai/v1` |
| Ollama | `http://localhost:11434/v1` |
| LM Studio | `http://localhost:1234/v1` |
| OpenCode Go | `https://opencode.ai/inference/go/openai/v1` |
| OpenCode Console（按量） | `https://opencode.ai/inference/openai/v1` |
| Pi / Claude（经 OpenCode） | 使用 OpenCode Go 或 Console 的兼容地址 |
| 自建中转 | 它们提供的 OpenAI 兼容地址，通常以 `/v1` 结尾 |

在设置里可以：

1. 点击 **快速添加**，在弹窗中搜索并选择预设（OpenCode Go、Pi、Claude、OpenAI、Gemini、DeepSeek、Kimi 等 30+ 个服务）；
2. 填入 Base URL 与 API Key；
3. 点 **测试连接 / 拉取模型**；
4. 保存后，在输入框的模型选择器里切换。

> Base URL 一般填到 `/v1`，不要填完整的 `/chat/completions`。少数中转站使用不同的路径，按其文档填写。API Key 以明文保存在本机 `data/settings.json` 中，请勿把 `data/` 提交到公开仓库（已在 `.gitignore` 中忽略）。

---

## 功能

### 对话与工作区

- 新建对话时自动在 `workspaces/` 下创建独立目录。
- 对话标题由 AI 根据首条消息自动命名，侧边栏与顶栏同步更新；也可以手动重命名。
- AI 可以调用：
  - **联网搜索**（自动：搜狗 / 360 / 百度 → Bing 兜底；也可选 DuckDuckGo / 自建 SearXNG；主搜索失败时自动切换，可在设置中关闭）
  - **阅读网页**（提取正文）
  - **文件处理**（读写、列表、精确编辑，只能访问当前工作区）
  - **发送文件**（把工作区文件交付到对话中预览与下载）
  - **命令执行**（在工作区运行 Python、PowerShell、Java、Node 等真实命令）
  - **学术搜索**（Semantic Scholar）
  - **图片生成**（OpenAI 兼容 `/images/generations`）
- 每轮回复会显示可折叠的执行过程：思考链、工具调用、耗时与中间说明。思考链在流式生成时默认展开、可随时折叠；问题回答结束后，思考链和工具调用链都会自动折叠，之后点击即可重新展开。
- 只有通过 `send_file` 发送的文件才会出现在对话中；仅写入工作区、未发送的文件不会显示为交付物。
- 对话顶部可以查看工作区、复制/导出对话、打开资源管理器。
- 工作区抽屉可浏览文件、预览文本/图片、打开文档编辑器。
- 支持附件上传；文本附件会注入上下文，图片附件会传给支持视觉的模型。
- 支持停止生成、切换模型、按对话启用插件/技能。

### CutiAI

- **全局提示词**：每次对话都会注入。
- **跨对话记忆**：可开关。开启后 Cuti 获得 `save_memory` 核心工具，在用户提到重要、需要长期记住的事情时保存一句简短描述；记忆会在每次对话开始时自动载入，也可以在 CutiAI 页面手动新增、编辑和删除。
- **用量统计**：按天、按模型统计 tokens；服务端没返回 usage 时按字符估算。

### 任务中心

- 每天 / 一次 / 固定间隔三种调度。
- 任务在**本地服务进程**中运行，关闭网页不影响调度。
- 结果写入通知中心，并生成一个新的对话工作区。
- 每日第一次打开页面会生成「今日概览」通知（可在设置关闭）。
- 系统桌面通知需浏览器授权。

### 插件 / 工具 / 技能

- **工具与技能默认全部开启**。插件页只保留「工具」「技能」两个板块，MCP、API 与内置能力都作为工具呈现，不再要求用户区分类型。
- **工具（7 个板块）**：基本、效率与办公、金融、开发与工程、科研、法律、其他；包含无密钥公共 API（如国家法律法规数据库、OpenAlex、Crossref、天气、汇率、GitHub、npm、PyPI、巨潮公告）与可配置密钥的专业服务。
- **技能（7 个板块）**：办公效率、商业金融、学术研究、内容创作、工程研发、营销策略、审美设计；每个板块 10 个技能，来源为 GitHub 10k+ stars 的 Agent Skills 仓库。
- **先搜索再调用**：AI 通过 `search_plugins` 搜索能力，`use_skill` 按需加载技能方法论，`call_plugin` 执行非核心工具；核心工具（搜索、读网页、文件、命令执行）直接暴露。
- **密钥配置**：需要 Key 的工具在卡片上显示「需配置」，点击后弹出配置窗口；密钥只写入本机 `data/plugins.json`，不会上传。
- **思考难度**：快速 / 标准 / 极致三档，影响推理深度与工具轮数；默认最大工具轮数已提升到 60。
- **自定义技能 / 工具**：插件页可导入技能，或添加兼容 MCP 协议的自定义工具。

> 外部工具服务以本机进程运行，拥有当前用户权限。**只添加可信命令。**

### 工作台

把常用插件与技能组合成一套能力：

- 内置「学术研究」「内容创作」「办公交付」「金融分析」「代码工坊」「增长营销」。
- 支持创建、删除自定义组合。
- 一键创建带对应插件的新对话与独立工作区。

### PPT

- 输入主题、听众、页数与视觉方向，生成可直接播放的 HTML 演示。
- 键盘翻页、讲稿备注、打印友好、下载。
- 默认保存在 `workspaces/_studio/decks/`，同时在 `data/decks/` 保留服务副本。
- 内置演示技能：故事线、大纲、版式、数据叙事、讲稿。


### 深度研究

- 自动拆解子问题 → 联网检索 → 汇总来源 → 生成带引用的 Markdown 报告。
- 支持快速 / 标准 / 深度三档。
- 报告保存在 `workspaces/_studio/research/` 与 `data/research/`。
- 内置研究设计、文献综述、统计审查、引用规范等技能；可添加学术类 MCP。

### 文档

- 直接编辑任意对话工作区或 Studio 工作区中的 Markdown。
- 编辑器 / 预览双栏，移动端可切换。
- 自动保存、手动保存（`Ctrl/Cmd + S`）、字符/行数统计、下载。
- 空态、未保存、保存失败都有明确状态。

### 图片生成

- 调用 OpenAI 兼容 `/images/generations`，保存到 `workspaces/_studio/images/`。
- 支持 1–4 张、三种比例、图片模型覆盖。

- 点击图片可放大、下载。

### 办公工具：OfficeCLI 与 PPT Master

插件页「效率与办公」内置两个来自 GitHub 的开源工具：

- **OfficeCLI**（`iOfficeAI/OfficeCLI`）：单文件 Office CLI，可创建、读取、修改、校验 `.docx` / `.xlsx` / `.pptx`，支持 JSON 输出、元素路径、模板合并和 HTML/PNG 渲染，不需要安装 Microsoft Office。
- **PPT Master**（`hugohe3/ppt-master`）：把文档、资料或主题转换成可编辑的原生 `.pptx`，保留 PowerPoint 原生形状、图表、动画与讲稿，也支持模板提取和原生 PPTX 编辑。

使用方式：

- **PPT 模式 / 文档模式**：两个工具直接提供给 AI，不需要搜索插件；PPT 任务优先用 `ppt_master` 生成原生 PPTX，Word / Excel / 文件校对用 `officecli`。
- **普通对话**：AI 通过 `search_plugins` 搜索到这两个插件，再按需 `call_plugin` 装载使用。
- 两个工具都安装到本机 `data/tools/`，不写入系统 PATH。第一次执行时自动下载官方 Release 并安装依赖（OfficeCLI 约 34 MB；PPT Master 约 22 MB 技能包 + Python 依赖）。如果本机装了 `uv`，PPT Master 依赖会优先用 `uv` 安装，速度更快。
- 网络受限时可以用 `CUTI_OFFICECLI_URL` 指定 OfficeCLI 二进制下载地址，或用 `CUTI_PPT_MASTER_ZIP` 指定本地技能包 ZIP；依赖下载慢时可用 `CUTI_PIP_INDEX` 指向 PyPI 镜像。
- 更新时让 AI 调用对应工具的 `update` 动作即可，会重新下载官方 Release，不依赖 git。

---

## 工作区结构

默认根目录为项目下的 `workspaces/`，可在 **设置 → 工作区** 修改。

```text
workspaces/
├─ 20261205-1530-新对话-a1b2/     # 每个对话一个
│  ├─ .cuti.json
│  ├─ uploads/
│  ├─ notes/
│  └─ ...                          # AI 创建的文件
└─ _studio/
   ├─ decks/                       # PPT 文件
   ├─ research/                    # 研究报告
   └─ images/                      # 生成的图片
```

本地数据目录：

```text
data/
├─ settings.json        # API 提供商、工作区、通知、上下文配置
├─ cutiai.json          # 全局提示词、记忆
├─ plugins.json         # 插件开关、自定义技能、MCP
├─ workbench.json       # 自定义工作台
├─ tasks.json           # 定时任务
├─ notifications.json   # 通知与每日概览状态
├─ usage.json           # token 用量
├─ conversations.json   # 对话索引（用于无限滚动）
├─ conversations/       # 每个对话的消息
├─ decks/               # PPT 服务副本
├─ research/            # 研究报告服务副本
└─ tools/               # 按需安装的 OfficeCLI / ppt-master
```

删除对话只会删除聊天记录，**不会删除工作区文件**。

---

## 环境变量

| 变量 | 说明 | 默认 |
| --- | --- | --- |
| `PORT` | HTTP 端口 | `3210` |
| `HOST` | 监听地址 | `127.0.0.1` |
| `CUTI_NO_OPEN` | 设为 `1` 时不自动打开浏览器 | — |
| `CUTI_DATA_DIR` | 覆盖 data 目录 | `./data` |
| `CUTI_WORKSPACE_ROOT` | 首次启动的默认工作区根目录 | `./workspaces` |
| `CUTI_LOG` | 设为 `1` 打印 API 访问日志 | — |
| `CUTI_OFFICECLI_URL` | 覆盖 OfficeCLI 二进制下载地址（离线/镜像） | 官方 GitHub Release |
| `CUTI_OFFICECLI_BIN` | 用本地已有的 OfficeCLI 二进制安装 | — |
| `CUTI_PPT_MASTER_ZIP` | 用本地 `ppt-master-skill-*.zip` 安装 | 官方 GitHub Release |
| `CUTI_PIP_INDEX` | 覆盖 ppt-master 依赖的 PyPI 镜像 | — |

---

## 安全与隐私

- 服务默认只监听 `127.0.0.1`，没有登录鉴权。**不要把端口直接暴露到公网**；如需远程访问，请放到带认证的反向代理后面。
- API Key 以明文保存在本机 `data/settings.json`。这是本地工具，不是多用户服务。
- **命令执行工具会在本机执行 AI 生成的命令**，拥有当前用户权限。文件工具被限制在当前工作区，但命令本身不是沙箱。
- **MCP 服务器是本地进程**，只添加可信命令。
- 联网搜索、模型调用、图片生成会把相关请求发送给你配置的第三方服务；其他数据默认留在本机。
- 搜索使用 Node 的 `fetch`，不会自动读取 Windows 系统代理。`start.bat` 会按顺序探测 `HTTPS_PROXY` / `HTTP_PROXY` 环境变量、系统代理注册表、本机常见代理端口（7890、7891、7897、10809 等），找到可用的 HTTP 代理后自动注入；也可以手动设置 `HTTPS_PROXY`（例如 `http://127.0.0.1:7890`）覆盖自动探测。使用 TUN 模式时无需任何配置。
- 建议在独立系统用户或虚拟机中运行高风险的 AI 生成代码。

---

## 项目结构

```text
server.js                 # HTTP 服务、SSE、静态文件与全部 API
start.bat                 # Windows 启动脚本：自动探测并注入代理
scripts/
  proxy-detect.cjs        # 代理探测（环境变量 / 系统代理 / 本机端口）
lib/
  agent.js                # OpenAI 兼容流式对话与工具回路
  tools.js                # 核心工具、MCP 工具与插件调度
  mcp.js                  # 极简 MCP stdio JSON-RPC 客户端
  tool-catalog.js         # 7 大板块工具目录
  skill-catalog.js        # 7 大板块技能目录
  plugin-catalog.js       # 合并目录、密钥状态、工作台预设
  plugin-runtime.js       # search_plugins / use_skill / call_plugin 与 API 适配器
  office-tools.js         # OfficeCLI 与 PPT Master 的按需安装和运行
  image.js                # 图片生成
  studio.js               # PPT、深度研究、Deck HTML 渲染
  scheduler.js            # 定时任务
  store.js                # JSON 持久化与数据模型
  paths.js / util.js      # 路径与工具函数
public/
  index.html
  styles.css              # 黑白扁平设计系统
  js/
    app.js                # 路由、侧栏、历史无限滚动、通知
    views/                # 对话、面板、Studio、设置
    markdown.js           # 安全 Markdown 渲染器
    icons.js / ui.js / api.js / state.js
data/                     # 运行时生成
workspaces/               # 运行时生成
```

---

## 设计

- 暖白纸感背景 `#f7f7f4`，柔和的白色表面与细线分隔。
- 苔绿 `#2f6b57` 作为唯一强调色：焦点、启用、链接与数据。
- 14–20px 圆角、极轻阴影、充足的留白。
- 字体优先 Inter / 系统中文字体；品牌与标题使用衬线字体，正文使用无衬线字体。
- 所有页面使用一致的字号层级，正文不低于 15px，辅助信息不低于 12px。
- 响应式支持桌面、平板与手机；支持键盘焦点与 `prefers-reduced-motion`。

---

## 已验证与未验证

本项目交付前实际验证过：

- 无依赖启动、`/api/bootstrap`、设置、历史分页、通知、任务创建与执行。
- 真实模型对话流式输出与真实命令执行工具调用。
- 本地 mock OpenAI 兼容服务的流式对话、工具调用、usage、PPT JSON 生成、图片 b64 保存。
- MCP stdio 握手、工具列表与工具调用。
- PPT 生成与 iframe 预览、深度研究报告、文档新建/编辑/自动保存、图片生成、附件上传、工作区文件预览。
- OfficeCLI 实际创建并校验 `.pptx` / `.docx`；ppt-master 技能包安装、完整性检查、项目初始化与脚本运行。
- 桌面 / 移动端关键页面截图检查。

未在当前环境验证（因为环境无法访问外网或没有真实 Key）：

- 真实第三方模型端点、真实 DuckDuckGo/SearXNG 检索、Semantic Scholar 检索。
- 真实图片 API、视觉模型读图、Windows 资源管理器的实际弹出行为。
- 生产级多用户鉴权与反向代理部署。

---

## 开发

```powershell
npm run dev    # node --watch server.js
```

没有构建步骤。修改 `public/` 后刷新即可；修改 `lib/` 或 `server.js` 需重启服务。

---

## License

MIT。见 [LICENSE](LICENSE)。
