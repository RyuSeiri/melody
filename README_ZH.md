# Melody for Windows

[English](./README.md)

Melody 是一款基于 Electron + TypeScript 的 Windows 音乐播放器，整合本地音乐库与多个音乐平台。

## 主要功能

- **本地音乐**：添加后递归扫描所有子文件夹，支持隐藏目录和目录链接；识别 `mp3`、`flac`、`m4a`、`aac`、`ogg`、`opus`、`wav` 等格式，并自动读取标签、封面和歌词。
- **在线音乐**：支持网易云音乐、QQ 音乐、酷狗音乐、波点音乐、Spotify、Apple Music、YouTube Music 和 Deezer。
- **国际平台**：Spotify、YouTube Music 和 Deezer 支持官方 OAuth、搜索及账号歌单；Amazon Music 已保留平台入口，但其 Web API 仍为闭测。
- **账号登录**：支持二维码登录；QQ 音乐可切换 QQ 或微信扫码，网易云音乐和 QQ 音乐还支持导入浏览器 Cookie。
- **音乐搜索**：按平台搜索歌曲并支持翻页加载。
- **在线歌单**：读取账号的喜欢、自建及收藏歌单，也可将在线歌单收藏到本地歌单。
- **本地歌单**：创建、重命名、删除歌单，并混合收录本地与在线歌曲。
- **歌词显示**：支持本地 LRC、内嵌歌词和在线歌词；可显示翻译、逐行滚动并点击跳转。
- **播放控制**：支持列表循环、单曲循环、随机播放、音量和音质设置。
- **系统集成**：支持 Windows 媒体控制（SMTC）和键盘媒体键。
- **快捷键**：
  - `Space`：播放 / 暂停
  - `Ctrl+←` / `Ctrl+→`：上一首 / 下一首
  - `Enter`：播放选中歌曲
  - `Esc`：收起歌词
- **主题皮肤**：支持深色、浅色、海洋、森林以及跟随 Windows 系统配色，选择会自动保存。
- **多语言**：支持简体中文、English 和日本語，可随时切换并自动保存；缺少翻译的内容会回退到英文。

## 环境要求

- Windows
- Node.js 20 或更高版本
- npm

## 开发

```powershell
npm install
# 如果安装时未生成 Electron，请手动下载：
node node_modules\electron\install.js

npm start
```

常用命令：

```powershell
npm run build  # 编译 TypeScript 并复制静态资源
npm test       # 构建并运行单元测试
npm run dist   # 生成 NSIS 安装包和便携版 EXE
```

打包产物位于 `release\`。

如果 PowerShell 禁止执行 `npm.ps1`，请改用 `npm.cmd`。

## 国际平台凭据

凭据必须通过环境变量配置，不要写入源码或提交到版本库。

```powershell
$env:SPOTIFY_CLIENT_ID = "..."

$env:YOUTUBE_API_KEY = "..."
$env:YOUTUBE_OAUTH_CLIENT_ID = "..."
$env:YOUTUBE_OAUTH_CLIENT_SECRET = "..."

$env:DEEZER_APP_ID = "..."
$env:DEEZER_APP_SECRET = "..."

$env:APPLE_MUSIC_DEVELOPER_TOKEN = "..."
$env:APPLE_MUSIC_USER_TOKEN = "..."  # 可选，用于读取个人资料库
$env:APPLE_MUSIC_STOREFRONT = "cn"    # 可选
$env:MELODY_OAUTH_PORT = "8765"       # 可选，本地回调端口
```

Spotify、Google 和 Deezer 回调地址使用应用启动时分配的本地回环端口：

```text
http://127.0.0.1:8765/callback
```

如果修改 `MELODY_OAUTH_PORT`，也需要修改回调地址。请在对应开发者后台注册该回调地址。

开发或测试时可设置独立用户数据目录，避免影响日常使用中的设置、登录状态和歌单：

```powershell
$env:MELODY_USER_DATA = "$env:TEMP\melody-dev-profile"
npm.cmd start
```

## 数据与隐私

应用数据默认保存在 `%APPDATA%\Melody`。登录凭证在支持的 Windows 系统上通过 Electron `safeStorage` 与 Windows DPAPI 加密保存。

## 在线播放限制

- 未登录时，部分在线歌曲可能因版权或账号权限无法播放。
- 酷狗音乐的部分功能和播放地址需要登录。
- VIP 或会员歌曲需要账号自身具备对应权限；应用不会绕过版权或会员限制。
- 部分平台可能限制中国大陆以外地区的网络请求。
- Spotify 完整播放依赖官方 Web Playback SDK 和 Premium；当前版本只播放平台提供的预览片段。
- Apple Music、YouTube Music 完整播放必须使用各自官方播放器，本版本不提取音频流。
- Deezer 仅播放官方提供的 30 秒试听片段。
- Amazon Music Web API 当前仅对受邀开发者开放，未获批准时登录、搜索和歌单功能会显示明确错误。
- Melody 不绕过 DRM、会员限制、音频加密或平台签名保护。

## 项目结构

| 路径 | 说明 |
| --- | --- |
| `src/main/main.ts` | 主进程、窗口、IPC 与平台注册 |
| `src/main/store.ts` | 设置、账号、设备标识和本地歌单存储 |
| `src/main/local.ts` | 本地音乐扫描、标签、歌词与封面读取 |
| `src/main/providers/` | 各音乐平台的搜索、登录、播放、歌词和歌单实现 |
| `src/main/providers/oauth.ts` | 桌面应用 OAuth 回环登录辅助逻辑 |
| `src/main/qq/` | QQ 音乐 HTTP、账号和 API 实现 |
| `src/preload/preload.ts` | 安全暴露渲染进程使用的 `window.melody` API |
| `src/renderer/` | 原生 DOM 渲染界面与样式 |
| `src/shared/` | 共享类型和 LRC 解析 |
| `test/` | 单元测试 |

## 技术栈

- Electron
- TypeScript
- Lucide
- music-metadata
- qrcode
- Node.js 内置测试运行器
