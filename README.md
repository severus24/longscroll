# 长卷 LONGSCROLL

**把 Markdown 与 GPT HTML，铺成一张长图；也能在本机给图片脱敏。**<br>
**Turn Markdown and GPT HTML into polished long images, and redact images locally.**

[在线体验 Live Demo](https://severus24.github.io/longscroll/) · [中文](#中文说明) · [English](#english)

---

## 中文说明

长卷是一款本地优先的 Markdown 长图编辑器，把文档、笔记和 AI 对话排成适合手机阅读与分享的高清长图。

桌面端左侧为实时阅读预览，右侧为 Markdown 编辑区；移动端会自动切换为“预览 / 编辑”双 Tab。

### 功能

- Markdown 实时预览与本地自动保存
- 粘贴 GPT 回答的完整 HTML，直接套用长图主题或保留安全内联样式
- 直接粘贴 ChatGPT DOM HTML 时自动识别并启用原样式，适配卡片、网格、checkbox、时间线、徽章、缩略图、表格、引用等组件
- 适配 ChatGPT 代码块、Shiki 暗色高亮、行内代码与 KaTeX/MathML 公式
- 图片脱敏工作台：上传或粘贴图片后，通过本机 OCR 点选词块或手动框选涂黑
- 图片脱敏结果按原尺寸导出 PNG / JPEG，识别与导出均在本机完成
- 可拖拽调整左右分栏，自动记住最近宽度
- 导入 `.md`、`.markdown`、`.txt` 文件
- 支持本地图片上传、粘贴和拖放
- 支持 GFM 任务列表与复选框
- 四套阅读主题
- 字号、行高和段距调整
- iPhone 16 Pro Max 模拟：`440 × 956` 视口，输出宽度 `1200 px`
- 固定模式支持 `320–2400 px` 自定义实时渲染宽度，高度自适应
- PNG / JPEG 导出
- 本地版使用 Playwright 截图，支持长内容分段拼接
- 静态版使用浏览器端导出，无需后端服务
- 桌面端与移动端响应式布局

### 本地启动

```bash
npm install
npx playwright install chromium
npm run dev
```

打开 `http://127.0.0.1:5173`。

macOS 也可以先双击 `install.command`，再双击 `start.command`。启动脚本会自动选择空闲端口，并优先使用本机 Google Chrome。

如需手动指定端口或浏览器：

```bash
LONGSHOT_WEB_PORT=5183 \
LONGSHOT_API_PORT=4175 \
LONGSHOT_CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
npm run dev
```

### 生产构建

```bash
npm run build
npm start
```

默认访问 `http://127.0.0.1:4174`。

### 功能测试

```bash
npm run test:features
```

测试覆盖 GPT HTML 文件导入、样式净化与保留、长图导出一致性，以及长截图 OCR 切片和整行脱敏。

### GitHub Pages

```bash
npm run deploy
```

该命令会把静态站点发布到 `gh-pages` 分支。

GitHub Pages 无法运行 Node/Playwright 导出服务，因此线上版本会自动使用浏览器端高清长图导出。
超长文章会按段渲染并流式合成为单个 PNG，避免浏览器画布高度限制；超长 JPEG 会自动回退为 PNG。

### 项目结构

```text
longscroll/
├── doc/                 产品文档 / Product notes
├── public/              静态资源 / Static assets
├── server/              本地导出服务 / Local export server
├── src/                 前端与文章样式 / Frontend and article styles
├── index.html
├── package.json
├── vite.config.js
├── install.command
└── start.command
```

---

## English

Longscroll is a local-first Markdown long-image editor. It turns documents, notes, and AI conversations into polished long images that are easy to read and share on mobile.

The desktop layout places the live reading preview on the left and the Markdown editor on the right. On mobile, it switches to a two-tab “Preview / Editor” layout.

### Features

- Live Markdown preview and local autosave
- Paste GPT HTML and render it with the current long-image theme or safe inline styles
- Local image redaction with OCR word selection and manual black-box drawing
- Export redacted images at their original dimensions as PNG or JPEG
- Resizable split view with saved width
- Import `.md`, `.markdown`, and `.txt` files
- Upload, paste, and drag local images
- GFM task lists and checkboxes
- Four reading themes
- Adjustable font size, line height, and paragraph spacing
- iPhone 16 Pro Max simulation with a `440 × 956` viewport and `1200 px` output
- Custom fixed-mode render width from `320–2400 px`, with automatic height
- PNG / JPEG export
- Playwright-powered local capture with long-content chunking
- Browser-side export for the static site, with no backend required
- Responsive desktop and mobile layouts

### Run Locally

```bash
npm install
npx playwright install chromium
npm run dev
```

Open `http://127.0.0.1:5173`.

On macOS, you can also run `install.command` and then `start.command`. The launcher selects free ports automatically and prefers an installed Google Chrome.

To specify ports or a browser manually:

```bash
LONGSHOT_WEB_PORT=5183 \
LONGSHOT_API_PORT=4175 \
LONGSHOT_CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
npm run dev
```

### Production Build

```bash
npm run build
npm start
```

Open `http://127.0.0.1:4174` by default.

### GitHub Pages

```bash
npm run deploy
```

This publishes the static site to the `gh-pages` branch.

GitHub Pages cannot run the Node/Playwright export service. The hosted version automatically uses the browser-side high-resolution image exporter instead.
Very long articles are rendered in chunks and streamed into one PNG, avoiding browser canvas height limits. Oversized JPEG exports automatically fall back to PNG.

---

## Tech Stack

- Vite
- Markdown-it
- DOMPurify
- Lucide
- Express
- Playwright
- Sharp
- html-to-image
