<p align="center">
  <a name="top"></a>
  <img src="docs/assets/banner.png" alt="CutiAIBrowser — 把任意 OpenAI 兼容 API 变成你的本地 AI 工作台" width="100%" />
</p>

<h1 align="center">CutiAIBrowser</h1>

<p align="center">
  <b>把任意 OpenAI 兼容 API，变成能交付的本地 AI 工作台。</b><br />
  对话 · 搜索 · 文件 · 命令 · 任务 · 插件 · PPT · 深度研究 · 文档 · 图片
</p>

<p align="center">
  <a href="#english">English</a> · <b>简体中文</b>
</p>

<p align="center">
  <a href="https://github.com/SchengFromChina/cutiaibrowser/stargazers"><img src="https://img.shields.io/github/stars/SchengFromChina/cutiaibrowser?style=flat-square&color=4c5cff" alt="GitHub stars" /></a>
  <a href="https://github.com/SchengFromChina/cutiaibrowser/network/members"><img src="https://img.shields.io/github/forks/SchengFromChina/cutiaibrowser?style=flat-square&color=9b5cff" alt="GitHub forks" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2f6b57?style=flat-square" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/version-1.2.1-4c5cff?style=flat-square" alt="Version 1.2.1" />
  <img src="https://img.shields.io/badge/Node.js-20%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js 20+" />
  <img src="https://img.shields.io/badge/dependencies-0-ff6b3d?style=flat-square" alt="Zero npm dependencies" />
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-6b7280?style=flat-square" alt="Windows, macOS, Linux" />
  <img src="https://img.shields.io/badge/PRs-welcome-9b5cff?style=flat-square" alt="PRs welcome" />
</p>

> [!TIP]
> 没有构建步骤，没有数据库，没有 Docker，也没有 npm 运行时依赖。安装 Node.js 20+，执行 `npm start`，打开浏览器即可使用。

**CutiAIBrowser** 是一个本地优先的 AI 工作台。它把任何兼容 OpenAI `chat/completions` 协议的模型，接入一个真正能读写文件、运行命令、调用工具并生成交付物的浏览器界面。每个对话都有独立工作区，AI 的每一步操作都落在磁盘上，随时可以检查、继续和复用。

<sub>本项目是独立开源实现，界面与交互均为自有设计。</sub>

<table>
  <tr>
    <td width="25%" align="center">🏠<br /><b>本地优先</b><br /><sub>对话、文件、配置与用量都留在本机；没有中转服务器。</sub></td>
    <td width="25%" align="center">🧩<br /><b>零 npm 依赖</b><br /><sub>只需要 Node.js 20+；没有构建步骤、数据库或 Docker。</sub></td>
    <td width="25%" align="center">🗂️<br /><b>一对话一工作区</b><br /><sub>AI 真正读写文件、运行命令，结果留在磁盘上。</sub></td>
    <td width="25%" align="center">🎯<br /><b>能交付</b><br /><sub>报告、PPT、文档、表格、图片与代码，直接生成可用文件。</sub></td>
  </tr>
</table>

---

## 🧭 目录

<table width="100%">
  <tr>
    <td width="33%" valign="top">
      <b>开始</b><br />
      <a href="#screenshots">界面预览</a><br />
      <a href="#quick-start">快速开始</a><br />
      <a href="#providers">配置提供商</a><br />
      <a href="#env">环境变量</a>
    </td>
    <td width="33%" valign="top">
      <b>使用</b><br />
      <a href="#features">功能总览</a><br />
      <a href="#chat">对话与工作区</a><br />
      <a href="#cutiai">CutiAI</a><br />
      <a href="#tasks">任务中心</a><br />
      <a href="#plugins">插件 / 工具 / 技能</a><br />
      <a href="#workbench">工作台</a><br />
      <a href="#ppt">PPT</a><br />
      <a href="#research">深度研究</a><br />
      <a href="#docs">文档</a><br />
      <a href="#images">图片生成</a><br />
      <a href="#office">OfficeCLI 与 PPT Master</a>
    </td>
    <td width="33%" valign="top">
      <b>深入</b><br />
      <a href="#architecture">架构</a><br />
      <a href="#workspace-layout">工作区与数据</a><br />
      <a href="#security">安全与隐私</a><br />
      <a href="#structure">项目结构</a><br />
      <a href="#design">设计</a><br />
      <a href="#status">验证状态</a><br />
      <a href="#development">开发与贡献</a><br />
      <a href="#thanks">致谢</a><br />
      <a href="#license">License</a>
    </td>
  </tr>
</table>

---

<a name="screenshots"></a>
## 🖼️ 界面预览

<p align="center">
  <img src="docs/screenshots/home.png" alt="CutiAIBrowser 首页：安静的暖白纸感界面、对话输入框与历史会话" width="100%" />
  <br />
  <sub>安静、克制的首页：暖白纸感、单一强调色，把注意力留给内容本身。</sub>
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/chat.png"><img src="docs/screenshots/chat.png" alt="对话界面：Markdown、表格、代码块与 token 统计" width="100%" /></a>
      <br /><sub><b>对话与交付物</b><br />Markdown、表格、代码块与 token 统计</sub>
    </td>
    <td width="50%" align="center">
      <a href="docs/screenshots/agent.png"><img src="docs/screenshots/agent.png" alt="执行过程：思考链、工具调用与耗时" width="100%" /></a>
      <br /><sub><b>可展开的执行过程</b><br />思考链、工具调用、耗时与中间说明</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/plugins.png"><img src="docs/screenshots/plugins.png" alt="插件页：86 个工具与 70 个技能" width="100%" /></a>
      <br /><sub><b>插件、工具与技能</b><br />86 个工具、70 个技能，按 7 大板块组织</sub>
    </td>
    <td width="50%" align="center">
      <a href="docs/screenshots/workbench.png"><img src="docs/screenshots/workbench.png" alt="工作台：学术研究、内容创作、办公交付、金融分析等组合" width="100%" /></a>
      <br /><sub><b>工作台</b><br />把常用插件与技能组合成一套可复用能力</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/docs.png"><img src="docs/screenshots/docs.png" alt="文档编辑器：编辑与预览双栏、自动保存" width="100%" /></a>
      <br /><sub><b>文档</b><br />编辑 / 预览双栏，自动保存，支持 Markdown</sub>
    </td>
    <td width="50%" align="center">
      <a href="docs/screenshots/cutiai.png"><img src="docs/screenshots/cutiai.png" alt="CutiAI：全局提示词、跨对话记忆与用量统计" width="100%" /></a>
      <br /><sub><b>CutiAI</b><br />全局提示词、跨对话记忆与用量统计</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/settings.png"><img src="docs/screenshots/settings.png" alt="设置：任意 OpenAI 兼容提供商与搜索配置" width="100%" /></a>
      <br /><sub><b>设置</b><br />30+ 预设，任意 OpenAI 兼容端点</sub>
    </td>
    <td width="50%" align="center">
      <a href="docs/screenshots/dark.png"><img src="docs/screenshots/dark.png" alt="夜间主题下的对话界面" width="100%" /></a>
      <br /><sub><b>夜间主题</b><br />完整的深色外观，跟随系统或手动切换</sub>
    </td>
  </tr>
</table>

<details>
<summary><b>📱 更多：移动端</b></summary>
<br />
<p align="center">
  <img src="docs/screenshots/mobile.png" alt="移动端对话界面" width="320" />
  <br />
  <sub>响应式布局：桌面、平板与手机共用同一套界面。</sub>
</p>
</details>

---

<a name="quick-start"></a>
## 🚀 快速开始

### 环境要求

| 依赖 | 版本 | 说明 |
| --- | --- | --- |
| **Node.js** | **20 或更高**（推荐 22 / 24） | 运行本地服务与全部 API |
| **Python** | 3（推荐） | 命令执行工具默认优先使用 Python；PPT Master 需要 Python 3.10–3.14 |
| **浏览器** | 最新版 Chrome / Edge / Firefox / Safari | 界面无需构建，刷新即可 |
| **操作系统** | Windows / macOS / Linux | Windows 可直接使用 `start.bat` |

### 启动

```bash
git clone https://github.com/SchengFromChina/cutiaibrowser.git
cd cutiaibrowser
npm start
```

没有 npm 依赖，因此 **不需要 `npm install`，也没有构建步骤**。

Windows 也可以直接双击 `start.bat`。它会自动探测 `HTTPS_PROXY` / `HTTP_PROXY`、系统代理注册表与本机常见代理端口，并把可用的 HTTP 代理注入服务进程。

默认地址：**http://127.0.0.1:3210**。启动后会自动打开浏览器。

```powershell
# 换一个端口
$env:PORT="3211"; npm start

# 不自动打开浏览器
$env:CUTI_NO_OPEN="1"; npm start
```

### 首次配置

首次打开时，如果没有可用提供商，请先在 **设置 → API** 添加一个 OpenAI 兼容端点：

1. 点击 **快速添加**，搜索并选择预设（OpenCode Go、Pi、Claude、OpenAI、Gemini、DeepSeek、Kimi 等 30+ 个服务）；
2. 填入 Base URL 与 API Key；
3. 点击 **测试连接 / 拉取模型**；
4. 保存后，在输入框下方的模型选择器里切换模型。

> [!NOTE]
> Base URL 一般填到 `/v1`，不要填完整的 `/chat/completions`。少数中转站使用不同路径，按其文档填写。

### 📱 手机版

手机版可以让 Node.js 直接运行在 Android 上，不连接 PC 或中转服务器，只访问你配置的 AI API：

```bash
# Termux
pkg install -y git nodejs-lts
git clone <仓库地址> ~/cutiaibrowser
cd ~/cutiaibrowser
bash scripts/mobile-install.sh

# 或者手动启动
node mobile/main.js
```

- 默认数据目录 `~/.cuti/data`，工作区 `/storage/emulated/0/CutiAI/workspaces`；
- 启动后生成带 token 的本地地址，只监听 `127.0.0.1`；
- 支持真实 bash / Python / pip / stdio MCP；内置 APK 模式使用进程内 JS + sh 子集命令运行时；
- 设置 → 移动端可管理存储保留、低内存模式、命令保护和内存释放；
- APK 工程在 `mobile/app/`，调试包输出到 `mobile/app/dist/Cuti-arm64-debug.apk`；
- 完整说明见 [docs/mobile.md](docs/mobile.md)。

---

<a name="providers"></a>
## 🔌 支持的提供商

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

> [!WARNING]
> API Key 以明文保存在本机 `data/settings.json`。`data/` 已在 `.gitignore` 中忽略，请勿把其中的内容提交到公开仓库。

---

<a name="features"></a>
## ✨ 功能总览

| 模块 | 一句话说明 |
| --- | --- |
| 💬 **对话与工作区** | 每个对话独立目录，AI 可读写文件、运行命令、交付产物 |
| 🧠 **CutiAI** | 全局提示词、跨对话记忆、按天与按模型统计 tokens |
| ⏱️ **任务中心** | 每天 / 一次 / 固定间隔调度，关闭网页也会继续运行 |
| 🔌 **插件 / 工具 / 技能** | 86 个工具、70 个技能、7 大板块，先搜索再调用 |
| 🧰 **工作台** | 学术研究、内容创作、办公交付、金融分析、代码工坊、增长营销 |
| 📽️ **PPT** | 生成可直接播放的 HTML 演示，支持讲稿、打印与下载 |
| 🔬 **深度研究** | 拆解子问题、联网检索、汇总来源、生成带引用的报告 |
| 📝 **文档** | Markdown 双栏编辑、预览、自动保存与下载 |
| 🎨 **图片生成** | OpenAI 兼容 `/images/generations`，1–4 张、多种比例 |
| 📄 **OfficeCLI / PPT Master** | 原生 `.docx` / `.xlsx` / `.pptx` 的创建、编辑与校验 |

---

<a name="chat"></a>
### 💬 对话与工作区

- 新建对话时自动在 `workspaces/` 下创建独立目录，文件工具只能访问当前工作区。
- 对话标题由 AI 根据首条消息自动命名，侧边栏与顶栏同步更新，也可以手动重命名。
- AI 可以调用：
  - **联网搜索**：默认搜狗 / 360 / 百度 → Bing 兜底；也可选 DuckDuckGo / 自建 SearXNG，主搜索失败时自动切换。
  - **阅读网页**：并行提取正文，适合对照原文与交叉验证。
  - **文件处理**：读写、列表、精确编辑，限制在当前工作区。
  - **发送文件**：把工作区文件交付到对话中预览与下载。
  - **命令执行**：在工作区运行 Python、PowerShell、Java、Node 等真实命令。
  - **学术搜索**：Semantic Scholar。
  - **图片生成**：调用 OpenAI 兼容 `/images/generations`。
- 每轮回复都会显示可折叠的执行过程：思考链、工具调用、耗时与中间说明。流式生成时默认展开，回答结束后自动折叠，之后可随时重新展开。
- 只有通过 `send_file` 发送的文件才会出现在对话中；仅写入工作区、未发送的文件不会显示为交付物。
- 对话顶部可以查看工作区、复制 / 导出对话、打开资源管理器。
- 工作区抽屉可浏览文件、预览文本 / 图片、打开文档编辑器。
- 支持附件上传；文本附件注入上下文，图片附件传给支持视觉的模型。
- 支持停止生成、切换模型、按对话启用插件 / 技能。

<a name="cutiai"></a>
### 🧠 CutiAI

- **全局提示词**：每次对话都会注入。
- **跨对话记忆**：可开关。开启后 Cuti 获得 `save_memory` 核心工具；重要信息会保存为简短描述，并在每次对话开始时自动载入。也可以在 CutiAI 页面手动新增、编辑和删除。
- **用量统计**：按天、按模型统计 tokens；服务端未返回 usage 时按字符估算。

<a name="tasks"></a>
### ⏱️ 任务中心

- 每天 / 一次 / 固定间隔三种调度方式。
- 任务在**本地服务进程**中运行，关闭网页不影响调度。
- 结果写入通知中心，并生成一个新的对话工作区。
- 每日第一次打开页面会生成「今日概览」通知（可在设置中关闭）。
- 系统桌面通知需要浏览器授权。

<a name="plugins"></a>
### 🔌 插件 / 工具 / 技能

- **工具与技能默认全部开启**。插件页只保留「工具」「技能」两个板块，MCP、API 与内置能力都作为工具呈现。
- **工具（7 个板块）**：基本、效率与办公、金融、开发与工程、科研、法律、其他；包含无密钥公共 API（如国家法律法规数据库、OpenAlex、Crossref、天气、汇率、GitHub、npm、PyPI、巨潮公告）与可配置密钥的专业服务。
- **技能（7 个板块）**：办公效率、商业金融、学术研究、内容创作、工程研发、营销策略、审美设计；每个板块 10 个技能，来源为 GitHub 10k+ stars 的 Agent Skills 仓库。
- **先搜索再调用**：AI 通过 `search_plugins` 搜索能力，`use_skill` 按需加载技能方法论，`call_plugin` 执行非核心工具；核心工具（搜索、读网页、文件、命令执行）直接暴露。
- **密钥配置**：需要 Key 的工具在卡片上显示「需配置」，点击后弹出配置窗口；密钥只写入本机 `data/plugins.json`。
- **思考难度**：快速 / 标准 / 极致三档，默认工具调用预算分别为 12 / 40 / 80 轮；每执行 10 次工具会在系统提示词中更新剩余次数。send_file 不占用轮数且预算用尽后仍可交付文件，PPT、文档、深度研究可在设置中单独配置预算并禁用快速挡位。
- **上下文预算**：最大上下文默认 1,000,000 tokens（1M），可在设置中修改；使用超过 90% 时可选择终止对话、压缩为结构化工作摘要，或搜索式上下文（摘要 + 按段落归档历史 + `search_dialog` 检索）。
- **自定义能力**：插件页可导入技能，或添加兼容 MCP 协议的自定义工具。

> [!CAUTION]
> 外部工具服务与本机 MCP 服务器以当前用户权限运行。**只添加可信的命令与服务器。**

<a name="workbench"></a>
### 🧰 工作台

把常用插件与技能组合成一套能力：

- 内置「学术研究」「内容创作」「办公交付」「金融分析」「代码工坊」「增长营销」。
- 支持创建、删除自定义组合。
- 一键创建带对应插件的新对话与独立工作区。

<a name="ppt"></a>
### 📽️ PPT

- 输入主题、听众、页数与视觉方向，生成可直接播放的 HTML 演示。
- 键盘翻页、讲稿备注、打印友好、下载。
- 默认保存在 `workspaces/_studio/decks/`，同时在 `data/decks/` 保留服务副本。
- 内置演示技能：故事线、大纲、版式、数据叙事、讲稿。

<a name="research"></a>
### 🔬 深度研究

- 自动拆解子问题 → 联网检索 → 汇总来源 → 生成带引用的 Markdown 报告。
- 支持快速 / 标准 / 深度三档。
- 报告保存在 `workspaces/_studio/research/` 与 `data/research/`。
- 内置研究设计、文献综述、统计审查、引用规范等技能；可添加学术类 MCP。

<a name="docs"></a>
### 📝 文档

- 直接编辑任意对话工作区或 Studio 工作区中的 Markdown。
- 编辑器 / 预览双栏，移动端可切换。
- 自动保存、手动保存（`Ctrl/Cmd + S`）、字符 / 行数统计、下载。
- 空态、未保存、保存失败都有明确状态。

<a name="images"></a>
### 🎨 图片生成

- 调用 OpenAI 兼容 `/images/generations`，保存到 `workspaces/_studio/images/`。
- 支持 1–4 张、三种比例、图片模型覆盖。
- 点击图片可放大、下载。

<a name="office"></a>
### 📄 办公工具：OfficeCLI 与 PPT Master

插件页「效率与办公」内置两个来自 GitHub 的开源工具：

- **OfficeCLI**（[`iOfficeAI/OfficeCLI`](https://github.com/iOfficeAI/OfficeCLI)）：单文件 Office CLI，可创建、读取、修改、校验 `.docx` / `.xlsx` / `.pptx`，支持 JSON 输出、元素路径、模板合并和 HTML / PNG 渲染，不需要安装 Microsoft Office。
- **PPT Master**（[`hugohe3/ppt-master`](https://github.com/hugohe3/ppt-master)）：把文档、资料或主题转换成可编辑的原生 `.pptx`，保留 PowerPoint 原生形状、图表、动画与讲稿，也支持模板提取和原生 PPTX 编辑。

使用方式：

- **PPT 模式 / 文档模式**：两个工具直接提供给 AI，不需要搜索插件；PPT 任务优先用 `ppt_master` 生成原生 PPTX，Word / Excel / 文件校对用 `officecli`。
- **普通对话**：AI 通过 `search_plugins` 搜索到这两个插件，再按需 `call_plugin` 装载使用。
- 两个工具都安装到本机 `data/tools/`，不写入系统 PATH。第一次执行时自动下载官方 Release 并安装依赖（OfficeCLI 约 34 MB；PPT Master 约 22 MB 技能包 + Python 依赖）。如果本机装了 `uv`，PPT Master 依赖会优先用 `uv` 安装。
- 网络受限时可以用 `CUTI_OFFICECLI_URL` 指定 OfficeCLI 二进制下载地址，或用 `CUTI_PPT_MASTER_ZIP` 指定本地技能包 ZIP；依赖下载慢时可用 `CUTI_PIP_INDEX` 指向 PyPI 镜像。
- 更新时让 AI 调用对应工具的 `update` 动作即可，会重新下载官方 Release，不依赖 git。

<a name="skills"></a>
### 🧩 技能库：本地完整技能

- 70 个内置技能与 GitHub 来源的对应关系在 `lib/skill-sources.js`，完整技能预装到 `data/skills/<skill-id>/`，保留 `SKILL.md` 以及 `references/`、`scripts/`、`templates/` 等附件。
- 首次部署或更新技能时运行 `npm run skills:install`；只安装缺失项可省略参数，强制刷新用 `npm run skills:install -- --force`，也可以只更新指定技能：`npm run skills:install -- --only=office-docx,eng-code-review`。
- 插件页的技能详情也提供「下载到本地 / 更新本地技能 / 删除本地副本」按钮。
- 运行时 `search_plugins` 只负责检索，`use_skill` 直接读取本地 `SKILL.md` 和附件，不访问 GitHub。需要读取附件时调用 `use_skill({"skill_id":"office-docx","file":"references/xxx.md"})`；技能脚本可用 `run_command` 在本地技能目录中执行。
- 预装时 GitHub API 未认证限 60 次/小时；遇到限流可设置 `GITHUB_TOKEN` 环境变量，或稍后重试。

---

<a name="architecture"></a>
## 🏗️ 架构

```mermaid
flowchart LR
  subgraph Browser["浏览器 · 本地 UI"]
    UI["对话 / 工作台 / Studio<br/>无构建步骤"]
  end

  subgraph Local["本机 · Node.js 20+"]
    Server["server.js<br/>HTTP · SSE · 静态文件"]
    Agent["Agent Loop<br/>流式对话 · 工具回路"]
    Tools["Tools · Skills · MCP<br/>86 工具 / 70 技能"]
    Store["data/<br/>设置 · 记忆 · 用量"]
    Workspace["workspaces/<br/>每个对话独立目录"]
  end

  subgraph External["你配置的外部服务"]
    LLM["OpenAI 兼容 API<br/>对话 · 图片"]
    Search["搜索 / 学术 / 数据源"]
    Office["OfficeCLI · PPT Master"]
  end

  UI <-->|HTTP + SSE| Server
  Server --> Agent
  Agent --> Tools
  Agent <-->|流式请求| LLM
  Tools <-->|API / CLI| Search
  Tools <-->|本地安装| Office
  Tools <--> Workspace
  Server <--> Store
```

- **单进程、单端口**：`server.js` 同时提供静态页面、JSON API 与 SSE 流，没有反向代理或数据库。
- **Agent 回路**：模型返回工具调用后，服务端执行工具、把结果回填上下文，直到得到最终回答；最大工具轮数可配置。
- **工作区隔离**：文件工具被限制在当前对话工作区；命令执行拥有当前用户权限，不是沙箱。
- **数据模型**：设置、记忆、插件、任务、用量与对话索引都是本机 JSON 文件，便于备份、迁移与审计。

---

<a name="env"></a>
## ⚙️ 环境变量

| 变量 | 说明 | 默认 |
| --- | --- | --- |
| `PORT` | HTTP 端口 | `3210` |
| `HOST` | 监听地址 | `127.0.0.1` |
| `CUTI_AUTH_TOKEN` | 本机访问令牌；手机端自动生成 | — |
| `CUTI_MOBILE` | 标记移动端运行 | — |
| `CUTI_NO_OPEN` | 设为 `1` 时不自动打开浏览器 | — |
| `CUTI_DATA_DIR` | 覆盖 `data` 目录 | `./data` |
| `CUTI_WORKSPACE_ROOT` | 首次启动的默认工作区根目录 | `./workspaces` |
| `CUTI_LOG` | 设为 `1` 打印 API 访问日志 | — |
| `CUTI_OFFICECLI_URL` | 覆盖 OfficeCLI 二进制下载地址（离线 / 镜像） | 官方 GitHub Release |
| `CUTI_OFFICECLI_BIN` | 用本地已有的 OfficeCLI 二进制安装 | — |
| `CUTI_PPT_MASTER_ZIP` | 用本地 `ppt-master-skill-*.zip` 安装 | 官方 GitHub Release |
| `CUTI_PIP_INDEX` | 覆盖 ppt-master 依赖的 PyPI 镜像 | — |

---

<a name="workspace-layout"></a>
## 📁 工作区与数据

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
├─ runs/                # 手机断点记录
├─ tmp/                 # 临时文件（可清理）
├─ decks/               # PPT 服务副本
├─ research/            # 研究报告服务副本
└─ tools/               # 按需安装的 OfficeCLI / ppt-master
```

> [!NOTE]
> 删除对话只会删除聊天记录，**不会删除工作区文件**。

---

<a name="security"></a>
## 🔒 安全与隐私

> [!WARNING]
> 这是一个单用户本地工具，默认没有登录鉴权。**不要把端口直接暴露到公网。** 如需远程访问，请放在带认证的反向代理后面。

- 服务默认只监听 `127.0.0.1`。
- API Key 以明文保存在本机 `data/settings.json`；这是本地工具，不是多用户服务。
- **命令执行工具会在本机执行 AI 生成的命令**，拥有当前用户权限。文件工具被限制在当前工作区，但命令本身不是沙箱。
- **MCP 服务器是本地进程**，只添加可信命令。
- 联网搜索、模型调用、图片生成会把相关请求发送给你配置的第三方服务；其他数据默认留在本机。
- 搜索使用 Node 的 `fetch`，不会自动读取 Windows 系统代理。`start.bat` 会按顺序探测 `HTTPS_PROXY` / `HTTP_PROXY` 环境变量、系统代理注册表、本机常见代理端口（7890、7891、7897、10809 等），找到可用的 HTTP 代理后自动注入；也可以手动设置 `HTTPS_PROXY` 覆盖自动探测。使用 TUN 模式时无需任何配置。
- 建议在独立系统用户或虚拟机中运行高风险的 AI 生成代码。

---

<a name="structure"></a>
## 🗂️ 项目结构

```text
server.js                 # HTTP 服务、SSE、静态文件与全部 API
start.bat                 # Windows 启动脚本：自动探测并注入代理
scripts/
  proxy-detect.cjs        # 代理探测（环境变量 / 系统代理 / 本机端口）
  mobile-install.sh       # Termux 安装脚本
mobile/
  main.js                 # 手机入口：数据目录、token、随机端口
lib/
  runtime.js              # 桌面 / Termux / 内置 Node 能力检测
  shell.js                # 统一 shell 适配与移动命令入口
  mobile-commands.js      # 无 child_process 时的进程内 JS/sh 命令运行时
  storage-manager.js      # 存储统计、清理与保留策略
  run-checkpoints.js      # 手机断点记录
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
  styles.css              # 设计系统
  js/
    app.js                # 路由、侧栏、历史无限滚动、通知
    views/                # 对话、面板、Studio、设置
    markdown.js           # 安全 Markdown 渲染器
    icons.js / ui.js / api.js / state.js
docs/                     # README 截图与品牌素材
data/                     # 运行时生成
workspaces/               # 运行时生成
```

---

<a name="design"></a>
## 🎨 设计

- 暖白纸感背景 `#f7f7f4`，柔和的白色表面与细线分隔。
- 苔绿 `#2f6b57` 作为唯一强调色：焦点、启用、链接与数据。
- 14–20px 圆角、极轻阴影、充足的留白。
- 字体优先 Inter / 系统中文字体；品牌与标题使用衬线字体，正文使用无衬线字体。
- 所有页面使用一致的字号层级，正文不低于 15px，辅助信息不低于 12px。
- 响应式支持桌面、平板与手机；支持键盘焦点与 `prefers-reduced-motion`。

| 角色 | 色值 | 用途 |
| --- | --- | --- |
| 纸白 | `#f7f7f4` | 页面背景 |
| 表面 | `#ffffff` | 卡片与输入区 |
| 墨黑 | `#1c1c1a` | 正文与标题 |
| 苔绿 | `#2f6b57` | 强调、链接、启用状态 |
| 暖橙 | `#ff6b3d` | 品牌点缀 |
| 夜间背景 | `#111311` | 深色主题 |

---

<a name="status"></a>
## ✅ 验证状态

<details>
<summary><b>已验证</b>（交付前实际跑通）</summary>
<br />

- 无依赖启动、`/api/bootstrap`、设置、历史分页、通知、任务创建与执行。
- 真实模型对话流式输出与真实命令执行工具调用。
- 本地 mock OpenAI 兼容服务的流式对话、工具调用、usage、PPT JSON 生成、图片 b64 保存。
- MCP stdio 握手、工具列表与工具调用。
- PPT 生成与 iframe 预览、深度研究报告、文档新建 / 编辑 / 自动保存、图片生成、附件上传、工作区文件预览。
- OfficeCLI 实际创建并校验 `.pptx` / `.docx`；ppt-master 技能包安装、完整性检查、项目初始化与脚本运行。
- 桌面 / 移动端关键页面截图检查。

</details>

<details>
<summary><b>未在当前环境验证</b>（缺少外网或真实 Key）</summary>
<br />

- 真实第三方模型端点、真实 DuckDuckGo / SearXNG 检索、Semantic Scholar 检索。
- 真实图片 API、视觉模型读图、Windows 资源管理器的实际弹出行为。
- 生产级多用户鉴权与反向代理部署。

</details>

---

<a name="development"></a>
## 🛠️ 开发

```powershell
npm run dev    # node --watch server.js
```

- 没有构建步骤。修改 `public/` 后刷新页面即可；修改 `lib/` 或 `server.js` 需重启服务。
- 服务端使用原生 ESM，没有打包器与转译步骤。
- 数据目录与工作区默认在项目下，已在 `.gitignore` 中忽略。

<a name="contributing"></a>
### 🤝 贡献

欢迎提交 Issue 与 Pull Request：

1. Fork 仓库并创建分支：`git checkout -b feat/your-feature`；
2. 保持改动聚焦，一个 PR 解决一个问题；
3. 说明动机、行为变化与验证方式（截图 / 命令 / 复现步骤）；
4. 除非确有必要，不引入运行时依赖——「零 npm 依赖」是本项目的核心约束。

> [!IMPORTANT]
> 涉及命令执行、MCP、文件访问或密钥处理的改动，请在 PR 中明确说明安全边界。

<a name="thanks"></a>
## 🙏 致谢

- [OfficeCLI](https://github.com/iOfficeAI/OfficeCLI) 与 [PPT Master](https://github.com/hugohe3/ppt-master)：原生 Office 文件与 PPTX 能力。
- [Model Context Protocol](https://modelcontextprotocol.io)：MCP 工具生态。
- GitHub 社区的 Agent Skills 仓库：技能方法论的重要来源。
- 所有提交 Issue、反馈与 PR 的贡献者。

<a name="license"></a>
## 📄 License

[MIT](LICENSE) © 2026 CutiAIBrowser contributors

<p align="center">
  <sub>如果这个项目对你有帮助，欢迎点一个 ⭐ Star。</sub>
</p>

---

<a name="english"></a>
## 🇬🇧 English

<p align="center">
  <b>English</b> · <a href="#top">简体中文</a>
</p>

**CutiAIBrowser** is a local-first AI workbench that turns any OpenAI-compatible API into a browser-based environment where the model can actually read and write files, run commands, use tools, and produce deliverables. Every conversation gets its own workspace, and every artifact stays on your disk.

### Why Cuti

- 🏠 **Local-first** — conversations, files, settings, and usage data remain on your machine. There is no CutiAIBrowser server.
- 🧩 **Zero npm dependencies** — Node.js 20+ is all you need to start. No build step, no database, no Docker.
- 🗂️ **One workspace per chat** — the model reads, writes, edits, and runs commands inside a dedicated directory.
- 🎯 **Built for delivery** — reports, decks, documents, spreadsheets, images, and code are real files you can open and reuse.

### Screenshots

See the [screenshot gallery](#screenshots) above for the full tour: chat, execution trace, plugins, workbench, docs, CutiAI, settings, dark theme, and mobile.

### Quick start

Requirements: **Node.js 20+** (22/24 recommended), **Python 3** (recommended; PPT Master requires 3.10–3.14), and a modern browser.

```bash
git clone https://github.com/SchengFromChina/cutiaibrowser.git
cd cutiaibrowser
npm start
```

There are no npm dependencies, so `npm install` and a build step are not required. On Windows, you can double-click `start.bat`; it detects and injects an available HTTP proxy automatically.

Open **http://127.0.0.1:3210**. To change the port or disable auto-open:

```powershell
$env:PORT="3211"; npm start
$env:CUTI_NO_OPEN="1"; npm start
```

On first launch, go to **Settings → API**, choose from 30+ presets (OpenCode Go, Pi, Claude, OpenAI, Gemini, DeepSeek, Kimi, and more), enter the Base URL and API key, test the connection, and save. Any endpoint implementing OpenAI `chat/completions` works.

> [!WARNING]
> API keys are stored in plain text in `data/settings.json` on your machine. `data/` is git-ignored; never commit it.

### Features

| Area | Highlights |
| --- | --- |
| 💬 **Chat & workspace** | One directory per conversation; file read/write/edit, web search, page reading, academic search, command execution, sent-file previews, attachments, stop generation, per-chat models and plugins. |
| 🧠 **CutiAI** | Global system prompt, opt-in cross-conversation memory, and token usage by day and model. |
| ⏱️ **Tasks** | Daily / once / interval schedules that run in the local service process and keep running when the browser is closed. |
| 🔌 **Plugins** | 86 tools and 70 skills across 7 categories, plus MCP servers and custom skills. The model searches first, then loads a skill or calls a tool. Secrets stay in `data/plugins.json`. |
| 🧰 **Workbench** | Built-in combinations for research, content, office delivery, finance, engineering, and growth marketing. |
| 📽️ **PPT** | Playable HTML decks with speaker notes, keyboard navigation, print support, and downloads. |
| 🔬 **Research** | Sub-question decomposition, web retrieval, source aggregation, and cited Markdown reports in quick / standard / deep modes. |
| 📝 **Docs** | Markdown editor with live preview, autosave, manual save, and character/line counts. |
| 🎨 **Images** | OpenAI-compatible `/images/generations`, 1–4 images, multiple aspect ratios, and model override. |
| 📄 **Office** | OfficeCLI for native `.docx` / `.xlsx` / `.pptx` creation and validation; PPT Master for editable PowerPoint output. |

### Architecture

The diagram above applies to both languages. In short:

- One Node.js process serves the static UI, JSON API, and SSE stream on a single port.
- The agent loop streams model output, executes tool calls, feeds results back, and repeats up to the configured tool-round limit.
- Settings, memory, plugins, tasks, usage, and conversation indexes are plain JSON files under `data/`.
- File tools are confined to the current workspace. Command execution is **not** sandboxed and inherits your user privileges.

### Data layout

```text
workspaces/
├─ <conversation-id>/     # one workspace per chat
│  ├─ .cuti.json
│  ├─ uploads/
│  └─ ...                 # files created by the model
└─ _studio/
   ├─ decks/              # generated decks
   ├─ research/           # research reports
   └─ images/             # generated images

data/                     # settings, memories, plugins, tasks, usage, conversations
```

Deleting a conversation removes its chat history but **not** its workspace files.

### Security

> [!WARNING]
> This is a single-user local tool with no authentication. Do not expose the port to the public internet. Put it behind an authenticated reverse proxy if remote access is required.

- The server binds to `127.0.0.1` by default.
- API keys are stored in plain text in `data/settings.json`.
- **AI-generated commands run on your machine with your user privileges.** The file tools are workspace-scoped, but commands are not sandboxed.
- MCP servers are local processes; only add trusted commands.
- Search, model requests, and image generation send data to the third-party services you configure.
- `start.bat` auto-detects proxy settings on Windows; set `HTTPS_PROXY` manually to override. TUN mode needs no configuration.
- Run high-risk AI-generated code in a separate user account or virtual machine.

### Environment variables

| Variable | Description | Default |
| --- | --- | --- |
| `PORT` | HTTP port | `3210` |
| `HOST` | Bind address | `127.0.0.1` |
| `CUTI_NO_OPEN` | Set to `1` to skip opening the browser | — |
| `CUTI_DATA_DIR` | Override the data directory | `./data` |
| `CUTI_WORKSPACE_ROOT` | Default workspace root on first launch | `./workspaces` |
| `CUTI_LOG` | Set to `1` to log API requests | — |
| `CUTI_OFFICECLI_URL` | Override the OfficeCLI binary URL | Official release |
| `CUTI_OFFICECLI_BIN` | Install from a local OfficeCLI binary | — |
| `CUTI_PPT_MASTER_ZIP` | Install from a local `ppt-master-skill-*.zip` | Official release |
| `CUTI_PIP_INDEX` | Override the PyPI index for ppt-master | — |

### Development

```bash
npm run dev    # node --watch server.js
```

There is no build step. Refresh the page after editing `public/`; restart the service after editing `lib/` or `server.js`.

Contributions are welcome. Keep pull requests focused, explain the motivation and verification steps, and preserve the zero-runtime-dependency constraint unless there is a strong reason not to.

### License

[MIT](LICENSE) © 2026 CutiAIBrowser contributors

<p align="center">
  <sub>If CutiAIBrowser is useful to you, consider giving it a ⭐.</sub>
</p>
