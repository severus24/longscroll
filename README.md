# 长卷 LONGSCROLL

**把 Markdown 与 GPT HTML 铺成一张长图，也能在本机给图片脱敏。**<br>
**Turn Markdown and GPT HTML into polished long images, and redact images locally.**

[在线体验 Live Demo](https://severus24.github.io/longscroll/) · [中文](#中文说明) · [English](#english)

---

## 中文说明

长卷是一款本地优先的长图工具：既可以把 Markdown、GPT 回答的完整 HTML 排版成适合手机阅读的高清长图，也可以在浏览器里上传图片、识别文字并涂黑敏感区域后导出。

桌面端顶部可以切换「长图」和「图片脱敏」两个工作区；移动端会自动适配窄屏布局。

### 核心功能

#### 长图排版

- Markdown 实时预览与本地自动保存
- 支持 GFM 表格、任务列表、代码块和本地图片
- `Markdown / GPT HTML` 内容模式切换
- 粘贴 GPT 回答的完整 HTML，可直接套用当前主题或保留安全内联样式
- 直接粘贴 ChatGPT DOM HTML 时自动识别并启用「保留样式」
- 适配 ChatGPT 卡片、双列网格、徽章、缩略图、checkbox、自定义时间线、静态按钮、表格、引用、列表等组件
- 适配 ChatGPT 代码块、Shiki 暗色高亮、行内代码与 KaTeX/MathML 公式
- 四套阅读主题、字号、行高和段距调整
- iPhone 16 Pro Max 模拟：`440 × 956` 视口，默认输出宽度 `1200 px`
- 固定模式支持 `320–2400 px` 自定义实时渲染宽度，高度自适应
- PNG / JPEG 导出；超长 JPEG 会自动等比缩放到合法尺寸
- 本地服务使用 Playwright 分段截图与 Sharp 拼接，支持超长文章
- 静态站点使用浏览器端导出，无需后端服务

#### 图片脱敏

- 上传、粘贴或拖入 PNG / JPEG / WebP 图片
- 本地版优先使用 macOS Vision OCR；服务不可用时自动回退到浏览器 PaddleOCR PP-OCRv5
- PaddleOCR 不可用时再回退到 Tesseract.js；浏览器识别使用行框 + jieba-rs WASM 分词生成不重叠词块
- 首次使用浏览器 OCR 会显示模型下载、初始化与等待时间提示，加载完成后由浏览器缓存
- 支持中文、英文 OCR
- 长截图自动切片识别，并合并重叠区域的重复词块
- 「点选」模式把识别文字炸成可点击词块，也支持「整行」涂黑
- 「框选」模式可手动拖拽黑色遮罩
- 支持缩放、撤销、清空遮罩和键盘 `Backspace / Delete` 撤销
- 支持 PNG / JPEG 原尺寸导出
- 图片、OCR 和脱敏导出均在本地处理，不上传图片；浏览器 OCR 模型首次使用时可能从 CDN 下载

### 环境要求

- Node.js 20.19 或更新版本
- npm
- macOS 与 Swift / Vision：推荐，用于本地高精度 OCR
- Chromium：本地 Playwright 截图导出需要

如果没有安装 Playwright Chromium，可以运行：

```bash
npx playwright install chromium
```

非 macOS 环境无法使用 Vision，但会自动使用浏览器 PaddleOCR/Tesseract；浏览器 OCR 不可用时仍可使用手动框选和脱敏导出。

### 本地启动

```bash
npm install
npx playwright install chromium
npm run dev
```

默认打开：

```text
http://127.0.0.1:5173
```

macOS 也可以先双击 `install.command`，再双击 `start.command`。启动脚本会自动选择空闲端口，并优先使用本机 Google Chrome。

手动指定端口或浏览器：

```bash
LONGSHOT_WEB_PORT=5183 \
LONGSHOT_API_PORT=4175 \
LONGSHOT_CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
npm run dev
```

### 功能测试

```bash
npm run test:features
```

当前测试覆盖 11 个场景，包括：

- GPT HTML 文件导入和危险标签清理
- ChatGPT 卡片、网格、checkbox、时间线和组件间距
- ChatGPT 代码块、Shiki 高亮和 KaTeX/MathML 公式
- 旧 ChatGPT HTML 状态的自动迁移
- GPT HTML 与 Markdown 输出宽度一致
- 图片脱敏、长截图 OCR 切片和整行涂黑
- 浏览器 OCR 行框中文分词和不重叠词块坐标

### 生产构建

```bash
npm run build
npm start
```

默认访问 `http://127.0.0.1:4174`。

### GitHub Pages

```bash
npm run deploy
```

部署脚本会构建 `VITE_BASE_PATH=/longscroll/` 的静态资源并发布到 `gh-pages` 分支。

GitHub Pages 运行的是纯静态版本，与本地版的差异如下：

| 能力 | 本地版 | GitHub Pages |
| --- | --- | --- |
| Markdown / GPT HTML 长图 | 支持 | 支持 |
| ChatGPT DOM 原样式 | 支持 | 支持 |
| 浏览器端长图导出 | 作为回退方案 | 默认方案 |
| Playwright 服务端导出 | 支持 | 不支持 |
| OCR | macOS Vision，失败时回退 PaddleOCR v5，再回退 Tesseract | PaddleOCR PP-OCRv5，Tesseract 备用 |
| 手动框选图片脱敏 | 支持 | 支持 |
| 脱敏图片导出 | 服务端 Sharp / 浏览器 Canvas | 浏览器 Canvas |

线上版本会在浏览器内完成 OCR 和脱敏，不上传图片。首次使用浏览器 OCR 时需要从 CDN 下载 PaddleOCR/Tesseract 模型与运行文件，之后会由浏览器缓存。

### 项目结构

```text
longscroll/
├── doc/                  产品文档 / Product notes
├── public/               静态资源 / Static assets
├── server/
│   ├── index.js          导出、OCR 与脱敏 API
│   └── ocr.swift         macOS Vision OCR 脚本
├── src/
│   ├── main.js           长图工作区、HTML 模式与导出
│   ├── redactor.js       图片脱敏工作台
│   ├── chatgpt.css       ChatGPT HTML 组件兼容样式
│   ├── article.css       长图文章排版
│   ├── style.css         应用界面样式
│   └── sample.js         示例 Markdown
├── tests/
│   └── feature-smoke.mjs 浏览器端到端回归测试
├── index.html
├── package.json
├── vite.config.js
├── install.command
└── start.command
```

### 安全与隐私

- 所有内容处理均在本地浏览器或本机服务完成
- HTML 导入会移除脚本、iframe、表单和事件属性
- 内联样式只保留安全白名单，拦截 `url()`、`expression()`、`javascript:` 等值
- 图片脱敏不会将图片上传到第三方服务

---

## English

Longscroll is a local-first long-image studio. It turns Markdown and full GPT HTML answers into polished mobile-friendly images, and also provides a local image-redaction workspace for masking sensitive content.

Use the workspace switch in the top bar to move between **Long Image** and **Image Redaction**. The layout adapts to desktop and narrow mobile screens.

### Features

#### Long Images

- Live Markdown preview and local autosave
- GFM tables, task lists, code blocks, and local images
- `Markdown / GPT HTML` content modes
- Paste a complete GPT HTML answer and use either the active Longscroll theme or safe inline styles
- Automatic detection of ChatGPT DOM HTML, with original-style rendering enabled by default
- ChatGPT component support for cards, two-column grids, badges, thumbnails, checkboxes, timelines, buttons, tables, blockquotes, and lists
- ChatGPT code-block, Shiki dark highlighting, inline-code, and KaTeX/MathML formula support
- Four reading themes and adjustable font size, line height, and paragraph spacing
- iPhone 16 Pro Max simulation: `440 × 956` viewport and `1200 px` default output width
- Fixed mode with `320–2400 px` custom render width and automatic height
- PNG / JPEG export, with automatic scaling for oversized JPEGs
- Chunked Playwright capture and Sharp composition in the local server
- Browser-side export for static hosting

#### Image Redaction

- Upload, paste, or drag PNG / JPEG / WebP images
- macOS Vision OCR on the local server, with browser PaddleOCR PP-OCRv5 fallback and Tesseract as the final fallback
- Browser OCR uses detected line boxes plus jieba-rs WASM word segmentation to create non-overlapping word masks
- First-time browser OCR shows model download, initialization, and elapsed-time status; models are cached after loading
- Chinese and English OCR
- Automatic OCR tiling for long screenshots with overlap de-duplication
- Click recognized words or an entire line to create black masks
- Draw manual black rectangles in box-selection mode
- Zoom, undo, clear masks, and use `Backspace / Delete` to undo
- Export redacted PNG / JPEG images at their original dimensions
- Images and OCR results stay local; browser OCR model assets may be downloaded from a CDN on first use

### Requirements

- Node.js 20.19 or newer
- npm
- macOS with Swift / Vision for the highest-quality local OCR
- Chromium for Playwright-powered local export

Install Chromium if needed:

```bash
npx playwright install chromium
```

On non-macOS systems, Longscroll automatically falls back to browser OCR. Manual redaction remains available if browser OCR cannot load.

### Run Locally

```bash
npm install
npx playwright install chromium
npm run dev
```

Open `http://127.0.0.1:5173`.

On macOS, you can also run `install.command` and then `start.command`. The launcher selects free ports automatically and prefers an installed Google Chrome.

Manual port and browser configuration:

```bash
LONGSHOT_WEB_PORT=5183 \
LONGSHOT_API_PORT=4175 \
LONGSHOT_CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
npm run dev
```

### Tests

```bash
npm run test:features
```

The smoke suite covers 11 scenarios, including GPT HTML import and sanitization, ChatGPT cards/grids/checklists/timelines, component spacing, code and math rendering, saved-state migration, output-width parity, OCR tiling, non-overlapping word segmentation, and whole-line redaction.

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

This builds with `VITE_BASE_PATH=/longscroll/` and publishes the static site to the `gh-pages` branch.

The hosted static version supports Markdown and GPT HTML rendering, ChatGPT component styles, browser export, browser OCR, and manual redaction. It cannot run the local Express, Playwright, Sharp, or Swift/Vision services. Browser OCR prefers PaddleOCR PP-OCRv5, falls back to Tesseract.js, and fetches model/runtime assets from a CDN on first use; images are not uploaded.

### Project Layout

```text
longscroll/
├── server/index.js        Export, OCR, and image-redaction API
├── server/ocr.swift       macOS Vision OCR entry point
├── src/main.js            Long-image workspace and export
├── src/redactor.js        Image-redaction workspace
├── src/chatgpt.css        ChatGPT HTML compatibility styles
├── src/article.css        Article typography
├── src/style.css          Application UI
├── tests/feature-smoke.mjs
├── index.html
├── package.json
└── vite.config.js
```

### Privacy

- All processing happens in the browser or in the local Node service
- Imported HTML removes scripts, iframes, forms, and inline event handlers
- Inline CSS is restricted to a safe allowlist
- Image redaction does not upload images to third-party services

---

## Tech Stack

- Vite
- Markdown-it
- DOMPurify
- sanitize-html
- Lucide
- Express
- Playwright
- Sharp
- html-to-image
- macOS Vision / Swift OCR
- PaddleOCR PP-OCRv5 browser OCR
- ONNX Runtime Web
- jieba-rs WASM Chinese segmentation
- Tesseract.js browser fallback
