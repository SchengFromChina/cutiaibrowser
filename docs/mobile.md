# Cuti 手机版

手机版的目标：不连接 PC 或中转服务器，Node.js 直接在 Android 上运行 Agent，只访问你配置的 AI API 和工具 API。

目前仓库提供两层能力：

1. **移动核心（已完成）**：运行时能力检测、移动命令运行时、随机端口 + 本机 token、断点记录、存储/内存管理 API、移动端设置页、PWA 元信息。
2. **Termux 启动方式（已可用）**：在手机上安装 Node.js 后直接运行，支持真实 bash / Python / pip / stdio MCP。
3. **APK 内置 Node（构建方案）**：Capacitor 8 + `@capawesome/capacitor-nodejs`，适合做成一个独立 APK；受 Android 限制，内置模式没有 `child_process`，命令由移动命令运行时执行。

## 快速开始（Termux）

在手机浏览器打开 [F-Droid](https://f-droid.org/packages/com.termux/) 安装 Termux，然后：

```bash
pkg update
pkg install -y git nodejs-lts
git clone <你的仓库地址> ~/cutiaibrowser
cd ~/cutiaibrowser
bash scripts/mobile-install.sh
```

脚本会：

- 安装 `nodejs-lts`、`python`、`termux-api`、`termux-services`；
- 把数据放到 `~/.cuti/data`；
- 把工作区放到 `/storage/emulated/0/CutiAI/workspaces`（不可写时回退到 `~/CutiAI/workspaces`）；
- 创建 runit 服务 `cuti`；
- 执行 `termux-wake-lock`；
- 创建 `~/.termux/boot/start-cuti.sh`（需要安装 Termux:Boot 才会开机启动）；
- 输出带 token 的本地地址。

打开输出的地址即可。建议在 Chrome 里选择“添加到主屏幕”。

### 手动启动

```bash
cd ~/cutiaibrowser
export CUTI_DATA_DIR="$HOME/.cuti/data"
export CUTI_WORKSPACE_ROOT="/storage/emulated/0/CutiAI/workspaces"
export CUTI_NO_OPEN=1
export CUTI_AUTH_TOKEN="$(cat "$CUTI_DATA_DIR/.auth-token" 2>/dev/null || true)"
export NODE_OPTIONS="--max-old-space-size=384"
node mobile/main.js
```

首次启动会生成 `data/.auth-token` 和 `data/mobile-server.json`。URL 形如：

```text
http://127.0.0.1:3210/?token=<token>
```

## 后台运行

- Termux：`termux-wake-lock` + `termux-services` 守护；在系统设置中允许 Termux 不受电池优化限制。
- APK：原生前台服务 + 常驻通知 + `PARTIAL_WAKE_LOCK`，有活跃 Agent 时才持锁。
- Android 14+ 必须声明 foreground service type；长任务建议 `specialUse`。
- Android 15 的 `dataSync` 前台服务有 6 小时/24 小时限制，不适合长 Agent。
- 部分厂商（小米、华为、三星）会额外杀进程，需要允许自启动/后台运行。
- 进程被杀后，`data/runs/<conversationId>.json` 会保留最近进度；重新打开页面会提示“可恢复任务”。

## 移动命令运行时

内置 Node（nodejs-mobile）没有 `child_process`、`cluster`，因此 `run_command` 会切换到进程内运行时：

```text
node task.js
node -e "console.log(1 + 2)"
ls
cat report.md
echo hi > note.txt
grep -n keyword report.md
find . -name "*.md" -type f
cp report.md report-copy.md
rm note.txt
sha256sum report.md
base64 report.md
curl -s https://example.com/api
```

- 路径被限制在当前对话工作区。
- 默认超时 30 秒，输出上限约 24KB。
- 不支持 `python`、`pip`、`npm install`、`git`、PowerShell、OfficeCLI、PPT Master、stdio MCP。
- 需要真实 Python / bash / pip / OfficeCLI 时使用 Termux 模式。
- 设置中的“移动端命令保护”会拦截 `rm -rf /`、`mkfs`、`dd if=`、`curl ... | sh` 等高风险命令。

## 存储与内存

设置 → 移动端 / 存储：

- 查看聊天记录、对话工作区、Studio 产物、技能、工具、断点、临时目录的占用；
- 查看设备剩余空间；
- 清理孤立工作区、无效会话缓存、临时目录、旧 Studio 产物、旧 uploads；
- 按天保留 Studio 产物 / uploads；
- 查看 Node RSS、堆使用、活跃生成、SSE 连接、缓冲事件；
- “释放内存”会丢弃已完成 run 的事件缓冲、清理存储扫描缓存，并通知原生层回收 WebView 缓存。

相关 API：

```text
GET  /api/storage?force=1
POST /api/storage/clean   { "scope": "cache|studio|uploads|runs|history|all", "days": 30 }
GET  /api/memory
POST /api/memory/trim     { "keepRunning": true }
GET  /api/chat/recoverable
DELETE /api/chat/recoverable/:conversationId
```

手机上建议保持低内存模式：默认上下文 128k、上传 8MB、Node 堆 384MB（4GB 设备 256MB）。启动参数必须由启动器传入：

```bash
node --max-old-space-size=384 mobile/main.js
```

## APK 构建

`mobile/app/` 已经是可构建的 Capacitor 工程：

```text
Capacitor 8.7.1
  + @capawesome/capacitor-nodejs 0.3.1（Node 24.5，Android/iOS）
  + CutiForegroundService（specialUse 前台服务 + wake lock）
  + WebView 加载 http://127.0.0.1:<随机端口>/?token=...
```

构建：

```bash
cd mobile/app
npm install
npm run build
npx cap sync android
cd android
# Windows
gradlew.bat assembleDebug -PcutiAbis=arm64-v8a
# macOS/Linux
./gradlew assembleDebug -PcutiAbis=arm64-v8a
```

产物：`mobile/app/android/app/build/outputs/apk/debug/app-debug.apk`。

当前仓库也保留了一份 arm64 调试包：`mobile/app/dist/Cuti-arm64-debug.apk`（约 132MB，未提交到 git）。

实现说明：

- `scripts/build.mjs` 把 `server.js`、`lib/`、`public/`、`mobile/main.js` 复制到 `www/nodejs/`，Capacitor 再把 `www` 放进 APK assets。
- 插件自动解压 `nodejs/` 到应用私有目录并启动 `mobile/main.js`；`mobile/main.js` 通过 `bridge.app.datadir()` 把数据放在 `filesDir/data`，工作区放在 `filesDir/workspaces`。
- Node 启动后通过 `bridge.channel.post('server-ready', {url})` 通知 WebView；`src/main.js` 收到后跳转到带 token 的本地地址。
- `MainActivity` 启动 `CutiForegroundService`，服务持有 `PARTIAL_WAKE_LOCK` 并显示常驻通知；WebView 跳到本地地址由 `server.allowNavigation` 允许。
- `mobile/app/capacitor.config.json` 里 `server.allowNavigation` 必须包含 `127.0.0.1`，否则 WebView 会把本地地址交给系统浏览器打开。
- 如果 Gradle 依赖已缓存，可用 `--offline` 避免代理/网络问题；首次构建需要能访问 Google Maven、Maven Central 和 GitHub Releases。
- 只打包 `arm64-v8a` 可以显著减小 APK；Node 运行库是 16KB page size 兼容构建。
- 需要上架 Play 时，`specialUse`、`REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`、`MANAGE_EXTERNAL_STORAGE` 都要按政策申报或改用 SAF。

APK 的限制：

- 没有 `child_process`：不能跑系统 bash/python/OfficeCLI/stdio MCP；
- 默认工作区在应用私有目录，卸载 App 会一起删除；
- 需要导出/分享文件时通过 SAF / FileProvider；
- 若要在共享存储直接读写，需要 `MANAGE_EXTERNAL_STORAGE` 侧载版，Play 商店对该权限有严格限制。

## 已验证

- Android 16 x86_64 模拟器：APK 安装、启动、WebView 加载本地 Node 工作台；
- 内置 Node 运行时：`run_command` 执行 `node -e "console.log(6*7)"` 返回 42；
- 前台服务：按 Home 键后进程与本地 API 继续运行，通知常驻；
- 强制停止后重启：`filesDir/data` 中的对话与工作区保留；
- 存储/内存 API：统计、设备剩余空间、低内存模式、`memory/trim` 正常返回。

## 安全边界

- 服务只监听 `127.0.0.1`，但仍可能被同机其他 App 访问，因此移动端默认生成随机 token，WebView 使用 HttpOnly Cookie。
- API Key 存在应用私有目录 / Termux 家目录，请勿把 `data/` 提交到仓库。
- AI 生成的命令拥有当前 App/Termux 用户权限；移动端命令运行时把文件访问限制在工作区，但网络访问仍可能被提示注入利用。建议保持“命令保护”开启。
- 高风险任务建议在独立用户或虚拟机中运行。

## 测试清单

- [ ] Termux 安装脚本在 Android 13/14/15 上完成；
- [ ] 锁屏 30 分钟，Agent 继续运行并产生通知；
- [ ] 杀进程后重新打开，出现可恢复任务提示；
- [ ] 4GB 内存设备跑 100 条对话 + 图片上传，RSS < 400MB；
- [ ] 创建 1GB 工作区后，存储统计准确，清理不误删当前对话；
- [ ] 其他 App 不带 token 调 `/api/*` 返回 401；
- [ ] 移动命令运行时：ls/cat/grep/node/curl/重定向/管道通过；
- [ ] 内置模式确认 python/bash/OfficeCLI 返回明确不可用提示；
- [ ] 切换 Wi-Fi/5G 后流式请求能重试，不长时间白屏。
