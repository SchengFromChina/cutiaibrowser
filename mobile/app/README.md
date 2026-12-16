# Cuti Android 壳

这个目录把 `server.js`、`lib/`、`public/` 和 `mobile/main.js` 打包进一个 Android APK，Node.js 通过 `@capawesome/capacitor-nodejs` 在 App 进程内运行。

## 构建

需要 Node.js 20+、JDK 21、Android SDK（含 NDK 27 / CMake 3.22+）。首次构建需要访问 Google Maven、Maven Central 和 GitHub Releases；如果本机 `~/.gradle/gradle.properties` 里的代理已失效，先临时移除 `systemProp.*proxy*`，或在依赖已缓存后加 `--offline`。

```bash
npm install
npm run build
npx cap sync android
cd android
gradlew.bat assembleDebug -PcutiAbis=arm64-v8a
```

产物：

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

本仓库也保留了一份已验证的调试包：`dist/Cuti-arm64-debug.apk`。

## 结构

- `src/main.js` — Capacitor WebView 启动 Node 并等待 `server-ready` 消息；
- `scripts/build.mjs` — 把仓库核心复制到 `www/nodejs/`；
- `capacitor.config.json` — `nodeDir: nodejs`、`startMode: manual`、`allowNavigation` 包含 `127.0.0.1`；
- `android/.../CutiForegroundService.java` — 前台服务 + partial wake lock；
- `android/.../MainActivity.java` — 启动前台服务、请求通知权限。

## 注意

- 只支持 Android；iOS 不能长期后台常驻 Node。
- 内置 Node 没有 `child_process`：`run_command` 使用进程内 JS + sh 子集，Python/OfficeCLI/stdio MCP 需要 Termux 模式。
- 应用私有目录随卸载删除；重要文件请导出。
- 上架 Google Play 时，`specialUse` 前台服务需要申报。
