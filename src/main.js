import MarkdownIt from "markdown-it";
import taskLists from "markdown-it-task-lists";
import DOMPurify from "dompurify";
import { toJpeg, toPng } from "html-to-image";
import {
  Bold,
  Check,
  ChevronDown,
  Code2,
  Copy,
  createIcons,
  Download,
  Eye,
  Eraser,
  FileCode2,
  FileText,
  Heading2,
  Images,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  LoaderCircle,
  Maximize2,
  Minus,
  Monitor,
  PencilLine,
  Plus,
  Quote,
  RotateCcw,
  ScanText,
  SeparatorHorizontal,
  ShieldCheck,
  Smartphone,
  SquareDashed,
  Trash2,
  Undo2,
  Upload
} from "lucide";
import { sample } from "./sample.js";
import { initRedactor } from "./redactor.js";
import "./style.css";
import "./article.css";
import "./chatgpt.css";

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: false,
  typographer: false
});
md.use(taskLists, { enabled: false, label: true });

const STORAGE_KEY = "longshot-workspace-v1";
const SAMPLE_VERSION = 2;
const CHATGPT_STYLE_VERSION = 2;
const DEFAULT_EDITOR_WIDTH = 600;
const MIN_EDITOR_WIDTH = 420;
const MIN_PREVIEW_WIDTH = 360;
const SPLITTER_WIDTH = 9;
const DEVICE_RENDER_WIDTH = 440;
const DEVICE_OUTPUT_WIDTH = 1200;
const DEFAULT_RENDER_WIDTH = 800;
const MIN_RENDER_WIDTH = 320;
const MAX_RENDER_WIDTH = 2400;
const MAX_SINGLE_IMAGE_HEIGHT = 12_000;
const LONG_EXPORT_CHUNK_CSS_HEIGHT = 2_000;
const themes = new Set(["dark", "light", "paper", "blue"]);
const modes = new Set(["device", "fixed"]);
const formats = new Set(["png", "jpg"]);
const workspaces = new Set(["writer", "redactor"]);
const contentModes = new Set(["markdown", "html"]);
const htmlStyleModes = new Set(["theme", "preserve"]);
const safeInlineStyleProperties = new Set([
  "--markdown-link-color",
  "--puik-portal-zoom",
  "--color-border",
  "--color-border-subtle",
  "--color-text-secondary",
  "--color-surface-secondary",
  "--color-surface-tertiary",
  "--color-background-info-surface",
  "--theme-user-msg-bg",
  "--dil-radius-md",
  "--dil-radius-lg",
  "--dil-radius-xl",
  "--dil-radius-2xl",
  "--dil-image-loading-light-bg",
  "--w-box-gutter-block-end",
  "--w-box-gutter-block-start",
  "--w-box-gutter-inline-end",
  "--w-box-gutter-inline-start",
  "--spacing",
  "--divider-color",
  "--divider-size",
  "--smoothing-background-color",
  "--loading-block-duration",
  "--d-list-row-gap",
  "--gray-400",
  "--white",
  "--color-text-prose",
  "--w-box-flex-in-row",
  "--grid-item-column",
  "--grid-item-row",
  "--shiki-light",
  "--shiki-dark",
  "--shiki-light-bg",
  "--shiki-dark-bg",
  "color",
  "background",
  "background-color",
  "font",
  "font-size",
  "font-weight",
  "font-style",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-decoration",
  "text-transform",
  "white-space",
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "border",
  "border-color",
  "border-style",
  "border-width",
  "border-radius",
  "border-start-start-radius",
  "border-start-end-radius",
  "border-end-start-radius",
  "border-end-end-radius",
  "border-left",
  "border-top",
  "border-right",
  "border-bottom",
  "display",
  "gap",
  "width",
  "min-width",
  "max-width",
  "height",
  "min-height",
  "max-height",
  "overflow-x",
  "overflow",
  "vertical-align",
  "padding-block",
  "padding-block-start",
  "padding-block-end",
  "padding-inline",
  "padding-inline-start",
  "padding-inline-end",
  "margin-block",
  "margin-block-start",
  "margin-block-end",
  "margin-inline",
  "margin-inline-start",
  "margin-inline-end",
  "aspect-ratio",
  "flex",
  "flex-grow",
  "flex-shrink",
  "flex-basis",
  "object-fit",
  "object-position",
  "table-layout",
  "border-collapse",
  "border-spacing",
  "grid-template-columns",
  "grid-template-rows",
  "grid-auto-flow",
  "grid-auto-columns",
  "grid-auto-rows",
  "grid-column",
  "grid-row",
  "justify-items",
  "align-items",
  "font-variant-numeric",
  "-webkit-line-clamp",
  "list-style",
  "list-style-type"
]);

function readSavedState() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
  } catch {
    return {};
  }
}

const saved = readSavedState();
const shouldUseSample =
  typeof saved.markdown !== "string" ||
  (
    !saved.sampleVersion &&
    saved.markdown.startsWith("# 爱情博物馆：三十年后的我们") &&
    saved.markdown.includes("| 目的地 | 爱情博物馆 |")
  );
const savedChatGptHtml =
  typeof saved.html === "string" && isChatGptHtmlSource(saved.html);
const state = {
  markdown: shouldUseSample ? sample : saved.markdown,
  html: typeof saved.html === "string" ? saved.html : "",
  sampleVersion: SAMPLE_VERSION,
  workspace: workspaces.has(saved.workspace) ? saved.workspace : "writer",
  contentMode: contentModes.has(saved.contentMode) ? saved.contentMode : "markdown",
  htmlStyleMode:
    savedChatGptHtml &&
    saved.htmlStyleMode === "theme" &&
    saved.chatgptStyleVersion !== CHATGPT_STYLE_VERSION
      ? "preserve"
      : htmlStyleModes.has(saved.htmlStyleMode)
        ? saved.htmlStyleMode
        : "preserve",
  chatgptStyleVersion: CHATGPT_STYLE_VERSION,
  theme: themes.has(saved.theme) ? saved.theme : "dark",
  mode: modes.has(saved.mode) ? saved.mode : "device",
  format: formats.has(saved.format) ? saved.format : "png",
  renderWidth: clamp(
    Number(saved.renderWidth) || Number(saved.outputWidth) || DEFAULT_RENDER_WIDTH,
    MIN_RENDER_WIDTH,
    MAX_RENDER_WIDTH
  ),
  fontSize: clamp(Number(saved.fontSize) || 16, 13, 22),
  lineHeight: clamp(Number(saved.lineHeight) || 1.75, 1.35, 2.1),
  paragraphGap: clamp(Number(saved.paragraphGap) || 22, 8, 40),
  zoom: clamp(Number(saved.zoom) || 1, 0.5, 1.2),
  editorWidth: clamp(
    Number(saved.editorWidth) || DEFAULT_EDITOR_WIDTH,
    MIN_EDITOR_WIDTH,
    maxEditorWidth()
  ),
  mobileView: "preview"
};

const icons = {
  Bold,
  Check,
  ChevronDown,
  Code2,
  Copy,
  Download,
  Eye,
  Eraser,
  FileCode2,
  FileText,
  Heading2,
  Images,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  LoaderCircle,
  Maximize2,
  Minus,
  Monitor,
  PencilLine,
  Plus,
  Quote,
  RotateCcw,
  ScanText,
  SeparatorHorizontal,
  ShieldCheck,
  Smartphone,
  SquareDashed,
  Trash2,
  Undo2,
  Upload
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function maxEditorWidth() {
  return Math.max(
    MIN_EDITOR_WIDTH,
    window.innerWidth - MIN_PREVIEW_WIDTH - SPLITTER_WIDTH
  );
}

function currentRenderWidth() {
  return state.mode === "fixed" ? state.renderWidth : DEVICE_RENDER_WIDTH;
}

function currentOutputWidth() {
  return state.mode === "fixed" ? state.renderWidth : DEVICE_OUTPUT_WIDTH;
}

function currentSource() {
  return state.contentMode === "html" ? state.html : state.markdown;
}

function setCurrentSource(value) {
  if (state.contentMode === "html") state.html = value;
  else state.markdown = value;
}

function extractHtmlBody(value) {
  const source = String(value || "");
  const match = source.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const fragment = match ? match[1] : source;
  if (!fragment.trim()) return "";
  const parsed = new DOMParser().parseFromString(fragment, "text/html");
  return parsed.body.innerHTML;
}

function isChatGptHtmlSource(value) {
  return /data-markdown-text-style=["']assistant-message["']|data-d-component=["']title["']/i.test(
    String(value || "")
  );
}

function shouldUseChatGptStyles() {
  return (
    state.contentMode === "html" &&
    state.htmlStyleMode === "preserve" &&
    isChatGptHtmlSource(state.html)
  );
}

function sanitizeInlineStyle(value) {
  return String(value || "")
    .split(";")
    .map((declaration) => declaration.trim())
    .filter(Boolean)
    .filter((declaration) => {
      const separator = declaration.indexOf(":");
      if (separator < 0) return false;
      const property = declaration.slice(0, separator).trim().toLowerCase();
      const propertyValue = declaration.slice(separator + 1).trim();
      return (
        safeInlineStyleProperties.has(property) &&
        propertyValue &&
        !/(?:url\s*\(|expression\s*\(|javascript:|@import|behavior\s*:|-moz-binding)/i.test(propertyValue)
      );
    })
    .join("; ");
}

function sanitizeHtmlSource(value, preserveStyles = false) {
  const fragment = extractHtmlBody(value);
  if (!fragment.trim()) return "";
  const parsed = new DOMParser().parseFromString(fragment, "text/html");
  if (preserveStyles && isChatGptHtmlSource(fragment)) {
    parsed.body.querySelectorAll("button").forEach((button) => {
      const component = button.getAttribute("data-d-component");
      if (component === "checkbox") {
        const checkbox = document.createElement("span");
        checkbox.className = "chatgpt-checkbox";
        checkbox.setAttribute("data-d-component", "checkbox");
        checkbox.setAttribute(
          "data-state",
          button.getAttribute("aria-checked") === "true" ||
            button.getAttribute("data-state") === "checked"
            ? "checked"
            : "unchecked"
        );
        button.replaceWith(checkbox);
        return;
      }
      if (component === "button") {
        const staticButton = document.createElement("span");
        staticButton.className = "chatgpt-button";
        staticButton.setAttribute("data-d-component", "button");
        ["data-color", "data-variant", "data-size", "data-pill", "data-block"].forEach(
          (attribute) => {
            if (button.hasAttribute(attribute)) {
              staticButton.setAttribute(
                attribute,
                button.getAttribute(attribute) || ""
              );
            }
          }
        );
        while (button.firstChild) staticButton.appendChild(button.firstChild);
        button.replaceWith(staticButton);
        return;
      }
      button.remove();
    });
    parsed.body.querySelectorAll("[aria-hidden='true']").forEach((element) => {
      if (!element.hasAttribute("data-d-marker")) element.remove();
    });
    parsed.body.querySelectorAll("p").forEach((paragraph) => {
      if (
        !paragraph.textContent.trim() &&
        !paragraph.querySelector("img, svg, br, hr, video, audio, iframe")
      ) {
        paragraph.remove();
      }
    });
    parsed.body
      .querySelectorAll(
        [
          "[data-d-component='pressable']",
          "[data-d-component='popover-trigger']",
          "[data-d-image-loading]",
          "[hidden]",
          ".katex-html",
          ".qQKacKL6",
          ".TDEhyb5K",
          ".sw1xXdtI",
          ".oCs05XOp",
          ".lGemzxn0"
        ].join(",")
      )
      .forEach((element) => element.remove());
  }
  parsed.body.querySelectorAll("[style]").forEach((element) => {
    if (!preserveStyles) {
      element.removeAttribute("style");
      return;
    }
    const safeStyle = sanitizeInlineStyle(element.getAttribute("style"));
    if (safeStyle) element.setAttribute("style", safeStyle);
    else element.removeAttribute("style");
  });
  if (!preserveStyles) {
    parsed.body.querySelectorAll("[class]").forEach((element) => {
      element.removeAttribute("class");
    });
  }

  const clean = DOMPurify.sanitize(parsed.body.innerHTML, {
    USE_PROFILES: { html: true, mathMl: true },
    FORBID_TAGS: [
      "style",
      "script",
      "iframe",
      "object",
      "embed",
      "form",
      "input",
      "button",
      "textarea",
      "select",
      "link",
      "meta",
      "base"
    ],
    FORBID_ATTR: ["srcdoc"],
    ALLOW_DATA_ATTR: preserveStyles
  });
  const template = document.createElement("template");
  template.innerHTML = clean;
  template.content.querySelectorAll("a").forEach((link) => {
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "noreferrer noopener");
  });
  return template.innerHTML;
}

function renderCurrentContent() {
  if (state.contentMode === "html") {
    return sanitizeHtmlSource(state.html, state.htmlStyleMode === "preserve");
  }
  return DOMPurify.sanitize(md.render(state.markdown), {
    USE_PROFILES: { html: true },
    ADD_ATTR: ["target", "rel", "checked", "disabled"]
  });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function stripInlineMarkdown(value) {
  return String(value)
    .replace(/!\[([^\]]*)]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
    .replace(/[*_~`>#]/g, "")
    .trim();
}

function documentTitle() {
  if (state.contentMode === "html") {
    const clean = sanitizeHtmlSource(state.html, false);
    if (!clean) return "未命名长图";
    const parsed = new DOMParser().parseFromString(clean, "text/html");
    const heading = parsed.querySelector("h1, h2, h3");
    return heading?.textContent?.trim().slice(0, 60) || "GPT HTML 长图";
  }
  const heading = state.markdown.match(/^#\s+(.+)$/m);
  return heading ? stripInlineMarkdown(heading[1]) || "未命名长图" : "未命名长图";
}

function safeFilename() {
  return documentTitle().replace(/[\\/:*?"<>|]/g, "_").slice(0, 60);
}

function hydrateIcons() {
  createIcons({
    icons,
    attrs: {
      "stroke-width": 1.8,
      "aria-hidden": "true"
    }
  });
}

const app = $("#app");
app.innerHTML = `
  <div class="app-shell">
    <header class="app-header">
      <div class="brand-block" aria-label="长卷 Markdown 长图编辑器">
        <div class="brand-mark" aria-hidden="true"><span>卷</span></div>
        <div class="brand-copy">
          <strong>长卷</strong>
          <span>LONGSCROLL</span>
        </div>
        <span class="brand-tagline">把内容，铺成一张长图</span>
      </div>

      <div class="header-document">
        <span class="document-title" id="documentTitle">未命名长图</span>
        <span class="save-state" id="saveState"><i></i><span id="saveText">已保存</span></span>
      </div>

      <div class="header-actions">
        <div class="segmented workspace-switch" id="workspaceSwitch" aria-label="工作区切换">
          <button class="active" data-workspace="writer" type="button" title="长图排版">
            <i data-lucide="file-text"></i><span>长图</span>
          </button>
          <button data-workspace="redactor" type="button" title="图片脱敏">
            <i data-lucide="shield-check"></i><span>图片脱敏</span>
          </button>
        </div>
        <button class="button button-secondary reset-button" id="resetBtn" type="button" title="恢复示例内容">
          <i data-lucide="rotate-ccw"></i>
          <span>重置</span>
        </button>
        <button class="button button-primary" id="exportBtn" type="button">
          <i data-lucide="download"></i>
          <span>导出长图</span>
        </button>
      </div>
    </header>

    <nav class="mobile-tabs" aria-label="工作区切换">
      <button class="mobile-tab active" data-mobile-view="preview" type="button">
        <i data-lucide="eye"></i><span>预览</span>
      </button>
      <button class="mobile-tab" data-mobile-view="editor" type="button">
        <i data-lucide="pencil-line"></i><span>编辑</span>
      </button>
    </nav>

    <main
      class="studio"
      id="studio"
      data-mobile-view="preview"
      style="--editor-width: ${state.editorWidth}px"
    >
      <section class="preview-workspace" data-panel="preview" aria-label="手机阅读预览">
        <header class="workspace-header preview-header">
          <div class="workspace-title">
            <div>
              <span class="eyebrow">PREVIEW</span>
              <h1>手机阅读预览</h1>
              <div class="preview-output-facts" aria-label="长图输出尺寸">
                <span>输出宽度 <strong id="outputWidthValue">1200 px</strong></span>
                <i aria-hidden="true"></i>
                <span>高度 <strong>自适应</strong></span>
              </div>
            </div>
          </div>

          <div class="preview-actions">
            <div class="mode-stack">
              <div class="segmented mode-switch" id="modeSwitch" aria-label="渲染模式">
                <button class="active" data-mode="device" type="button">
                  <i data-lucide="smartphone"></i><span>iPhone</span>
                </button>
                <button data-mode="fixed" type="button">
                  <i data-lucide="monitor"></i><span>固定</span>
                </button>
              </div>
              <label class="render-width-control" id="renderWidthControl" hidden>
                <span>实时渲染宽度</span>
                <span class="render-width-input">
                  <input
                    id="renderWidthInput"
                    type="text"
                    pattern="[0-9]*"
                    value="${state.renderWidth}"
                    inputmode="numeric"
                    autocomplete="off"
                    spellcheck="false"
                    aria-label="固定模式的实时渲染宽度"
                  >
                  <span>px</span>
                </span>
              </label>
            </div>

            <div class="zoom-control" aria-label="预览缩放">
              <button id="zoomOutBtn" type="button" title="缩小预览"><i data-lucide="minus"></i></button>
              <span id="zoomValue">100%</span>
              <button id="zoomInBtn" type="button" title="放大预览"><i data-lucide="plus"></i></button>
              <button id="fitBtn" type="button" title="适应窗口"><i data-lucide="maximize-2"></i></button>
            </div>
          </div>
        </header>

        <div class="preview-stage" id="previewScroller">
          <div class="preview-artboard">
            <div class="preview-caption" id="previewCaption">
              <span class="live-state"><i></i> 实时排版</span>
              <span id="previewMeta">440 px · 正在计算高度</span>
            </div>

            <div class="phone-scale" id="phoneScale">
              <div class="phone-device" id="previewDevice">
                <div class="phone-button phone-button-left" aria-hidden="true"></div>
                <div class="phone-button phone-button-right" aria-hidden="true"></div>
                <div class="phone-screen theme-dark" id="previewPage">
                  <article class="article-content" id="previewContent"></article>
                  <div class="phone-home" aria-hidden="true"></div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div
        class="panel-splitter"
        id="panelSplitter"
        role="separator"
        aria-label="调整预览和编辑区域宽度"
        aria-orientation="vertical"
        aria-valuemin="${MIN_EDITOR_WIDTH}"
        aria-valuemax="${maxEditorWidth()}"
        aria-valuenow="${state.editorWidth}"
        tabindex="0"
        title="拖动调整左右宽度，双击恢复默认"
      >
        <span class="splitter-grip" aria-hidden="true"></span>
      </div>

      <section
        class="editor-workspace"
        id="editorWorkspace"
        data-panel="editor"
        data-content-mode="${state.contentMode}"
        aria-label="长图内容编辑器"
      >
        <header class="workspace-header editor-header">
          <div class="workspace-title editor-title-block">
            <div>
              <span class="eyebrow">CONTENT</span>
              <div class="editor-title-row">
                <h1>内容编辑</h1>
                <div class="segmented content-mode-switch" id="contentModeSwitch" aria-label="内容格式">
                  <button class="active" data-content-mode="markdown" type="button">Markdown</button>
                  <button data-content-mode="html" type="button">GPT HTML</button>
                </div>
              </div>
            </div>
          </div>

          <div class="editor-file-actions">
            <label class="icon-action" for="fileInput" title="导入 Markdown 或 HTML 文件">
              <i data-lucide="upload"></i>
              <span class="sr-only">导入源文件</span>
            </label>
            <input id="fileInput" type="file" accept=".md,.markdown,.txt,.html,.htm,text/markdown,text/plain,text/html" hidden />
            <label class="icon-action" for="imageInput" title="插入本地图片">
              <i data-lucide="image-plus"></i>
              <span class="sr-only">插入本地图片</span>
            </label>
            <input id="imageInput" type="file" accept="image/*" multiple hidden />
            <button class="icon-action" id="copyBtn" type="button" title="复制源码">
              <i data-lucide="copy"></i>
              <span class="sr-only">复制源码</span>
            </button>
            <button class="icon-action" id="clearBtn" type="button" title="清空内容">
              <i data-lucide="trash-2"></i>
              <span class="sr-only">清空内容</span>
            </button>
          </div>
        </header>

        <div class="format-toolbar" aria-label="内容格式工具">
          <div class="format-buttons">
            <button data-format="heading" type="button" title="二级标题"><i data-lucide="heading-2"></i></button>
            <button data-format="bold" type="button" title="粗体"><i data-lucide="bold"></i></button>
            <button data-format="italic" type="button" title="斜体"><i data-lucide="italic"></i></button>
            <button data-format="quote" type="button" title="引用"><i data-lucide="quote"></i></button>
            <button data-format="unordered-list" type="button" title="无序列表"><i data-lucide="list"></i></button>
            <button data-format="ordered-list" type="button" title="有序列表"><i data-lucide="list-ordered"></i></button>
            <button data-format="link" type="button" title="链接"><i data-lucide="link-2"></i></button>
            <button data-format="code" type="button" title="行内代码"><i data-lucide="code-2"></i></button>
            <button data-format="divider" type="button" title="分隔线"><i data-lucide="separator-horizontal"></i></button>
          </div>
          <span class="source-mode-label" id="sourceModeLabel">MARKDOWN</span>
          <span class="character-count" id="wordCount">0 字符</span>
        </div>

        <div class="editor-surface">
          <textarea
            id="editor"
            spellcheck="false"
            aria-label="长图内容编辑器"
            placeholder="在这里输入 Markdown..."
          ></textarea>
        </div>

        <section class="settings-panel" aria-labelledby="settingsTitle">
          <div class="settings-heading">
            <div>
              <span class="eyebrow">APPEARANCE</span>
              <h2 id="settingsTitle">排版与导出</h2>
            </div>
            <button class="settings-toggle" id="settingsToggle" type="button" aria-expanded="true" title="展开或收起设置">
              <i data-lucide="chevron-down"></i>
            </button>
          </div>

          <div class="settings-content" id="settingsContent">
            <div class="setting-block theme-block">
              <span class="setting-label">阅读主题</span>
              <div class="theme-options">
                <button class="theme-option selected" data-theme="dark" type="button">
                  <i class="swatch swatch-dark"></i><span>暗色</span>
                </button>
                <button class="theme-option" data-theme="light" type="button">
                  <i class="swatch swatch-light"></i><span>白纸</span>
                </button>
                <button class="theme-option" data-theme="paper" type="button">
                  <i class="swatch swatch-paper"></i><span>纸张</span>
                </button>
                <button class="theme-option" data-theme="blue" type="button">
                  <i class="swatch swatch-blue"></i><span>知识</span>
                </button>
              </div>
            </div>

            <div class="type-controls">
              <label class="range-control" for="fontSize">
                <span><span>字号</span><output id="fontSizeValue">16 px</output></span>
                <input id="fontSize" type="range" min="13" max="22" step="1" />
              </label>
              <label class="range-control" for="lineHeight">
                <span><span>行高</span><output id="lineHeightValue">1.75</output></span>
                <input id="lineHeight" type="range" min="1.35" max="2.1" step="0.05" />
              </label>
              <label class="range-control" for="paragraphGap">
                <span><span>段距</span><output id="paragraphGapValue">22 px</output></span>
                <input id="paragraphGap" type="range" min="8" max="40" step="1" />
              </label>
            </div>

            <div class="setting-block html-style-block" id="htmlStyleBlock" hidden>
              <span class="setting-label">HTML 样式</span>
              <div class="segmented light-segmented" id="htmlStyleSwitch">
                <button class="active" data-html-style="theme" type="button">适配主题</button>
                <button data-html-style="preserve" type="button">保留样式</button>
              </div>
            </div>

            <div class="export-settings-row">
              <div class="format-setting">
                <span class="setting-label">图片格式</span>
                <div class="segmented format-switch" id="formatSwitch">
                  <button class="active" data-format="png" type="button">PNG</button>
                  <button data-format="jpg" type="button">JPEG</button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </section>
    </main>

    <main class="redactor-workspace" id="redactorWorkspace" aria-label="图片脱敏工作台" hidden>
      <section class="redactor-stage" aria-label="图片脱敏预览">
        <header class="workspace-header preview-header redactor-header">
          <div class="workspace-title">
            <div>
              <span class="eyebrow">REDACT</span>
              <h1>图片脱敏</h1>
              <div class="preview-output-facts" aria-label="图片与遮罩信息">
                <span>图片 <strong id="redactorDimensions">未选择</strong></span>
                <i aria-hidden="true"></i>
                <span>遮罩 <strong id="redactorMaskCount">0 处</strong></span>
              </div>
            </div>
          </div>

          <div class="preview-actions redactor-actions">
            <div class="redactor-tools">
              <button class="button button-primary redactor-upload-button" type="button" data-redactor-upload>
                <i data-lucide="image-plus"></i><span>上传图片</span>
              </button>
              <div class="segmented redact-tool-switch" id="redactorToolSwitch" aria-label="脱敏工具">
                <button class="active" data-redact-tool="select" type="button" title="点选识别词块">
                  <i data-lucide="scan-text"></i><span>点选</span>
                </button>
                <button data-redact-tool="draw" type="button" title="手动框选">
                  <i data-lucide="square-dashed"></i><span>框选</span>
                </button>
              </div>
            </div>
            <div class="zoom-control" aria-label="图片缩放">
              <button id="redactorZoomOut" type="button" title="缩小图片"><i data-lucide="minus"></i></button>
              <span id="redactorZoomValue">100%</span>
              <button id="redactorZoomIn" type="button" title="放大图片"><i data-lucide="plus"></i></button>
              <button id="redactorZoomFit" type="button" title="适应窗口"><i data-lucide="maximize-2"></i></button>
            </div>
          </div>
        </header>

        <div class="redactor-viewport" id="redactorViewport">
          <div class="redactor-empty" id="redactorEmpty">
            <span class="redactor-empty-icon"><i data-lucide="images"></i></span>
            <strong>上传图片开始脱敏</strong>
            <span>也可以直接粘贴或拖入图片</span>
            <button class="button button-primary" type="button" data-redactor-upload>
              <i data-lucide="upload"></i><span>选择图片</span>
            </button>
          </div>

          <div class="redactor-artboard" id="redactorArtboard" hidden>
            <div class="redactor-image-shell" id="redactorImageShell">
              <img id="redactorImage" alt="待脱敏图片" draggable="false" />
              <div class="redactor-overlay" id="redactorOverlay" data-tool="select"></div>
            </div>
          </div>
        </div>
      </section>

      <aside class="redactor-panel" aria-label="大爆炸文字识别">
        <div class="settings-heading redactor-panel-heading">
          <div>
            <span class="eyebrow">BIG BANG</span>
            <h2>文字大爆炸</h2>
          </div>
          <span class="local-processing-badge"><i data-lucide="shield-check"></i>本机处理</span>
        </div>

        <div class="redactor-panel-content">
          <div class="ocr-status" id="redactorOcrStatus" data-state="idle">
            <span class="ocr-status-icon"><i data-lucide="scan-text"></i></span>
            <div>
              <span>识别状态</span>
              <strong>等待图片</strong>
            </div>
          </div>

          <div class="ocr-list" id="redactorOcrList">
            <div class="ocr-placeholder">上传图片后，文字会在这里炸开。</div>
          </div>

          <div class="redactor-panel-actions">
            <button class="button button-secondary" id="redactorUndoBtn" type="button" disabled>
              <i data-lucide="undo-2"></i><span>撤销</span>
            </button>
            <button class="button button-secondary" id="redactorClearBtn" type="button" disabled>
              <i data-lucide="eraser"></i><span>清空遮罩</span>
            </button>
          </div>

          <div class="redactor-format-block">
            <span class="setting-label">导出格式</span>
            <div class="segmented light-segmented" id="redactorFormatSwitch">
              <button class="active" data-redact-format="png" type="button">PNG</button>
              <button data-redact-format="jpg" type="button">JPEG</button>
            </div>
          </div>
        </div>
      </aside>
    </main>

    <input id="redactorFileInput" type="file" accept="image/png,image/jpeg,image/webp" hidden />

    <div class="drop-overlay" id="dropOverlay" aria-hidden="true">
      <div class="drop-target">
        <i data-lucide="upload"></i>
        <strong>松开以导入</strong>
        <span>长图内容或待脱敏图片</span>
      </div>
    </div>

    <div class="toast" id="toast" role="status" aria-live="polite"></div>
  </div>
`;

hydrateIcons();

const editor = $("#editor");
const previewContent = $("#previewContent");
const previewPage = $("#previewPage");
const previewDevice = $("#previewDevice");
const phoneScale = $("#phoneScale");
const previewScroller = $("#previewScroller");
const saveState = $("#saveState");
const saveText = $("#saveText");
const exportButton = $("#exportBtn");
const toastElement = $("#toast");
const editorWorkspace = $("#editorWorkspace");
const redactorWorkspace = $("#redactorWorkspace");
const resetButton = $("#resetBtn");

editor.value = currentSource();

let renderFrame = 0;
let saveTimer = 0;
let toastTimer = 0;
let isDropActive = false;
let redactor;
const redactorUi = {
  title: "图片脱敏",
  hasImage: false
};

redactor = initRedactor({
  toast,
  isActive: () => state.workspace === "redactor",
  onImageChange: (info) => {
    redactorUi.hasImage = Boolean(info);
    redactorUi.title = info?.name || "图片脱敏";
    if (state.workspace === "redactor") updateWorkspaceHeader();
  },
  onMaskCountChange: (count) => {
    if (state.workspace === "redactor" && redactorUi.hasImage) {
      saveText.textContent = count ? `已标记 ${count} 处` : "本机处理";
    }
  }
});

function setSaveStatus(status) {
  if (state.workspace === "redactor") {
    saveState.classList.remove("saving", "error");
    saveText.textContent = redactorUi.hasImage ? "本机处理" : "等待图片";
    return;
  }
  saveState.classList.toggle("saving", status === "saving");
  saveState.classList.toggle("error", status === "error");
  saveText.textContent = status === "saving" ? "正在保存" : status === "error" ? "保存失败" : "已保存";
}

function persistState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      markdown: state.markdown,
      html: state.html,
      sampleVersion: state.sampleVersion,
      workspace: state.workspace,
      contentMode: state.contentMode,
      htmlStyleMode: state.htmlStyleMode,
      chatgptStyleVersion: state.chatgptStyleVersion,
      theme: state.theme,
      mode: state.mode,
      format: state.format,
      renderWidth: state.renderWidth,
      fontSize: state.fontSize,
      lineHeight: state.lineHeight,
      paragraphGap: state.paragraphGap,
      zoom: state.zoom,
      editorWidth: state.editorWidth
    }));
    setSaveStatus("saved");
  } catch {
    setSaveStatus("error");
  }
}

function schedulePersist() {
  setSaveStatus("saving");
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(persistState, 260);
}

function syncControls() {
  const visibleCharacters = (previewContent.textContent || "").replace(/\s/g, "").length;
  const detectedChatGpt = state.contentMode === "html" && isChatGptHtmlSource(state.html);
  $("#documentTitle").textContent =
    state.workspace === "redactor" ? redactorUi.title : documentTitle();
  $("#wordCount").textContent = `${visibleCharacters.toLocaleString()} 字符`;
  $("#sourceModeLabel").textContent = detectedChatGpt
    ? "CHATGPT HTML"
    : state.contentMode === "html"
      ? "HTML"
      : "MARKDOWN";
  $("#sourceModeLabel").classList.toggle("is-chatgpt", detectedChatGpt);
  $("#zoomValue").textContent = `${Math.round(state.zoom * 100)}%`;
  $("#fontSize").value = state.fontSize;
  $("#lineHeight").value = state.lineHeight;
  $("#paragraphGap").value = state.paragraphGap;
  $("#fontSizeValue").textContent = `${state.fontSize} px`;
  $("#lineHeightValue").textContent = Number(state.lineHeight).toFixed(2);
  $("#paragraphGapValue").textContent = `${state.paragraphGap} px`;
  $("#clearBtn").disabled = !currentSource().trim();
  $("#outputWidthValue").textContent = `${currentOutputWidth().toLocaleString()} px`;
  $("#renderWidthInput").value = state.renderWidth;
  $("#renderWidthControl").hidden = state.mode !== "fixed";
  $("#htmlStyleBlock").hidden = state.contentMode !== "html";
  editor.placeholder = state.contentMode === "html"
    ? "粘贴 GPT 回答的完整 HTML 源码..."
    : "在这里输入 Markdown...";
  editorWorkspace.dataset.contentMode = state.contentMode;
  previewDevice.style.setProperty("--render-width", `${currentRenderWidth()}px`);
  if (state.workspace === "writer") {
    resetButton.title = state.contentMode === "html" ? "清空 HTML 内容" : "恢复示例内容";
    resetButton.querySelector("span").textContent = "重置";
    exportButton.querySelector("span").textContent = "导出长图";
  }

  $$("#contentModeSwitch button").forEach((button) => {
    const active = button.dataset.contentMode === state.contentMode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });

  $$("#htmlStyleSwitch button").forEach((button) => {
    const active = button.dataset.htmlStyle === state.htmlStyleMode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });

  $$("#modeSwitch button").forEach((button) => {
    const active = button.dataset.mode === state.mode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });

  $$("#formatSwitch button").forEach((button) => {
    const active = button.dataset.format === state.format;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });

  $$(".theme-option").forEach((button) => {
    const active = button.dataset.theme === state.theme;
    button.classList.toggle("selected", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function updateWorkspaceHeader() {
  document.body.dataset.workspace = state.workspace;
  $$("#workspaceSwitch button").forEach((button) => {
    const active = button.dataset.workspace === state.workspace;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });

  if (state.workspace === "redactor") {
    $("#documentTitle").textContent = redactorUi.title || "图片脱敏";
    saveText.textContent = redactorUi.hasImage ? "本机处理" : "等待图片";
    saveState.classList.remove("saving", "error");
    resetButton.title = "移除当前图片和遮罩";
    resetButton.querySelector("span").textContent = "清空";
    exportButton.querySelector("span").textContent = "导出脱敏图";
    exportButton.disabled = !redactorUi.hasImage || !redactor?.hasImage();
  } else {
    $("#documentTitle").textContent = documentTitle();
    resetButton.title = state.contentMode === "html" ? "清空 HTML 内容" : "恢复示例内容";
    resetButton.querySelector("span").textContent = "重置";
    exportButton.querySelector("span").textContent = "导出长图";
    exportButton.disabled = false;
    setSaveStatus("saved");
  }
}

function restoreExportButton() {
  const redactorActive = state.workspace === "redactor";
  exportButton.classList.remove("loading");
  exportButton.disabled = redactorActive && !redactor.hasImage();
  exportButton.innerHTML = redactorActive
    ? '<i data-lucide="download"></i><span>导出脱敏图</span>'
    : '<i data-lucide="download"></i><span>导出长图</span>';
  hydrateIcons();
}

function setWorkspace(workspace, persist = true) {
  state.workspace = workspaces.has(workspace) ? workspace : "writer";
  $("#studio").hidden = state.workspace !== "writer";
  redactorWorkspace.hidden = state.workspace !== "redactor";
  updateWorkspaceHeader();
  if (state.workspace === "writer") {
    requestAnimationFrame(updatePreviewMetrics);
  }
  if (persist) schedulePersist();
}

function setContentMode(mode, persist = true) {
  state.contentMode = contentModes.has(mode) ? mode : "markdown";
  editor.value = currentSource();
  render();
  if (persist) schedulePersist();
}

function setHtmlStyleMode(mode, persist = true) {
  state.htmlStyleMode = htmlStyleModes.has(mode) ? mode : "preserve";
  render();
  if (persist) schedulePersist();
}

function applyEditorWidth(value, persist = false) {
  state.editorWidth = Math.round(
    clamp(Number(value) || DEFAULT_EDITOR_WIDTH, MIN_EDITOR_WIDTH, maxEditorWidth())
  );
  $("#studio").style.setProperty("--editor-width", `${state.editorWidth}px`);

  const splitter = $("#panelSplitter");
  if (splitter) {
    splitter.setAttribute("aria-valuemax", String(Math.round(maxEditorWidth())));
    splitter.setAttribute("aria-valuenow", String(state.editorWidth));
    splitter.setAttribute("aria-valuetext", `编辑区 ${state.editorWidth} 像素`);
  }

  if (persist) schedulePersist();
  updatePreviewMetrics();
}

function updateScale() {
  const fitZoom = clamp(
    (previewScroller.clientWidth - (window.innerWidth <= 860 ? 24 : 48)) /
      (currentRenderWidth() + 18),
    0.15,
    1
  );
  const displayZoom = Math.min(state.zoom, fitZoom);
  const deviceWidth = currentRenderWidth() + 18;
  const deviceHeight = previewDevice.offsetHeight;
  phoneScale.style.width = `${Math.round(deviceWidth * displayZoom)}px`;
  phoneScale.style.height = `${Math.round(deviceHeight * displayZoom)}px`;
  previewDevice.style.transform = `scale(${displayZoom})`;
  $("#previewCaption").style.width = `${Math.round(deviceWidth * displayZoom)}px`;
  $("#zoomValue").textContent = `${Math.round(displayZoom * 100)}%`;
}

function updatePreviewMetrics() {
  previewDevice.style.setProperty("--render-width", `${currentRenderWidth()}px`);
  requestAnimationFrame(() => {
    updateScale();
    const articleHeight = Math.max(0, previewPage.scrollHeight);
    $("#previewMeta").textContent = `${currentRenderWidth().toLocaleString()} px · ${articleHeight.toLocaleString()} px`;
  });
}

function renderContent() {
  renderFrame = 0;
  const clean = renderCurrentContent();
  const rendered = clean && shouldUseChatGptStyles()
    ? `<div class="chatgpt-html">${clean}</div>`
    : clean;
  const emptyMessage = state.contentMode === "html"
    ? "粘贴 GPT 回答的 HTML 源码"
    : "开始输入 Markdown";

  previewContent.innerHTML = rendered || `<p class="empty-preview">${emptyMessage}</p>`;
  $$("a", previewContent).forEach((link) => {
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "noreferrer noopener");
  });

  previewPage.className = `phone-screen theme-${state.theme}`;
  previewPage.style.setProperty("--font-size", `${state.fontSize}px`);
  previewPage.style.setProperty("--line-height", state.lineHeight);
  previewPage.style.setProperty("--paragraph-gap", `${state.paragraphGap}px`);

  syncControls();
  updatePreviewMetrics();
  schedulePersist();
}

function render() {
  if (renderFrame) return;
  renderFrame = requestAnimationFrame(renderContent);
}

function toast(message, type = "default") {
  toastElement.textContent = message;
  toastElement.dataset.type = type;
  toastElement.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastElement.classList.remove("show"), 2600);
}

function replaceSelection(insert, selectFrom = insert.length, selectTo = insert.length) {
  const start = editor.selectionStart;
  const end = editor.selectionEnd;
  editor.setRangeText(insert, start, end, "end");
  editor.selectionStart = start + selectFrom;
  editor.selectionEnd = start + selectTo;
  editor.dispatchEvent(new Event("input", { bubbles: true }));
  editor.focus();
}

function wrapSelection(prefix, suffix, placeholder) {
  const selected = editor.value.slice(editor.selectionStart, editor.selectionEnd) || placeholder;
  replaceSelection(`${prefix}${selected}${suffix}`, prefix.length, prefix.length + selected.length);
}

function prefixSelectedLines(prefix) {
  const value = editor.value;
  const selectionStart = editor.selectionStart;
  const selectionEnd = editor.selectionEnd;
  const lineStart = value.lastIndexOf("\n", selectionStart - 1) + 1;
  const nextBreak = value.indexOf("\n", selectionEnd);
  const lineEnd = nextBreak === -1 ? value.length : nextBreak;
  const selected = value.slice(lineStart, lineEnd);
  const replacement = selected
    .split("\n")
    .map((line) => `${prefix}${line}`)
    .join("\n");

  editor.setRangeText(replacement, lineStart, lineEnd, "end");
  editor.selectionStart = lineStart;
  editor.selectionEnd = lineStart + replacement.length;
  editor.dispatchEvent(new Event("input", { bubbles: true }));
  editor.focus();
}

function applyFormat(format) {
  switch (format) {
    case "heading":
      prefixSelectedLines("## ");
      break;
    case "bold":
      wrapSelection("**", "**", "粗体文字");
      break;
    case "italic":
      wrapSelection("*", "*", "斜体文字");
      break;
    case "quote":
      prefixSelectedLines("> ");
      break;
    case "unordered-list":
      prefixSelectedLines("- ");
      break;
    case "ordered-list":
      prefixSelectedLines("1. ");
      break;
    case "link": {
      const selected = editor.value.slice(editor.selectionStart, editor.selectionEnd) || "链接文字";
      replaceSelection(`[${selected}](https://)`, selected.length + 3, selected.length + 11);
      break;
    }
    case "code": {
      const selected = editor.value.slice(editor.selectionStart, editor.selectionEnd);
      if (selected.includes("\n")) {
        replaceSelection(`\n\`\`\`\n${selected}\n\`\`\`\n`);
      } else {
        wrapSelection("`", "`", "代码");
      }
      break;
    }
    case "divider":
      replaceSelection("\n\n---\n\n");
      break;
  }
}

function insertMarkdownAtCursor(text) {
  const before = editor.value.slice(0, editor.selectionStart);
  const after = editor.value.slice(editor.selectionEnd);
  const leading = before && !before.endsWith("\n\n") ? "\n\n" : "";
  const trailing = after && !after.startsWith("\n\n") ? "\n\n" : "";
  replaceSelection(`${leading}${text}${trailing}`);
}

function setMobileView(view) {
  state.mobileView = view;
  $("#studio").dataset.mobileView = view;
  $$(".mobile-tab").forEach((button) => {
    const active = button.dataset.mobileView === view;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });
  if (view === "preview") updatePreviewMetrics();
}

function fitPreview() {
  const available = Math.max(240, previewScroller.clientWidth - 54);
  state.zoom = clamp(available / (currentRenderWidth() + 18), 0.15, 1);
  updateScale();
  schedulePersist();
}

function setZoom(next) {
  state.zoom = clamp(Math.round(next * 10) / 10, 0.5, 1.2);
  updateScale();
  schedulePersist();
}

async function readMarkdownFile(file) {
  const text = await file.text();
  let detectedChatGpt = false;
  if (/\.html?$/i.test(file.name) || file.type === "text/html") {
    state.contentMode = "html";
    state.html = text;
    detectedChatGpt = isChatGptHtmlSource(text);
    if (detectedChatGpt) state.htmlStyleMode = "preserve";
  } else {
    state.contentMode = "markdown";
    state.markdown = text;
  }
  editor.value = text;
  render();
  setMobileView("editor");
  toast(
    detectedChatGpt
      ? `已导入 ${file.name}，并识别 ChatGPT HTML`
      : `已导入 ${file.name}`,
    "success"
  );
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("图片读取失败"));
    reader.readAsDataURL(file);
  });
}

async function insertImageFiles(files) {
  const images = [...files].filter((file) => file.type.startsWith("image/"));
  if (!images.length) return;

  const snippets = [];
  for (const file of images) {
    if (file.size > 8 * 1024 * 1024) {
      toast(`${file.name} 超过 8 MB，已跳过`, "error");
      continue;
    }
    const dataUrl = await fileToDataUrl(file);
    const alt = file.name.replace(/\.[^.]+$/, "") || "图片";
    snippets.push(
      state.contentMode === "html"
        ? `<img src="${dataUrl}" alt="${escapeHtml(alt)}">`
        : `![${alt}](${dataUrl})`
    );
  }

  if (snippets.length) {
    insertMarkdownAtCursor(snippets.join("\n\n"));
    toast(`已插入 ${snippets.length} 张图片`, "success");
  }
}

function downloadBlob(blob, extension = state.format) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${safeFilename()}.${extension}`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

async function waitForPageImages(page) {
  const images = [...page.querySelectorAll("img")];
  await Promise.all(images.map((image) => {
    if (image.complete) return image.decode().catch(() => null);
    return new Promise((resolve) => {
      image.addEventListener("load", resolve, { once: true });
      image.addEventListener("error", resolve, { once: true });
    });
  }));
}

function decodeImageBlob(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("导出图片解码失败"));
    };
    image.src = url;
  });
}

async function resizeImageBlob(blob, targetWidth, format) {
  const image = await decodeImageBlob(blob);
  const targetHeight = Math.max(
    1,
    Math.round(image.naturalHeight * (targetWidth / image.naturalWidth))
  );
  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const context = canvas.getContext("2d");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, targetWidth, targetHeight);

  const mimeType = format === "jpg" ? "image/jpeg" : "image/png";
  return new Promise((resolve, reject) => {
    canvas.toBlob((resized) => {
      if (resized) resolve(resized);
      else reject(new Error("图片宽度调整失败"));
    }, mimeType, 0.92);
  });
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeUint32(target, offset, value) {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function pngChunk(type, data = new Uint8Array()) {
  const typeBytes = new TextEncoder().encode(type);
  const chunk = new Uint8Array(12 + data.length);
  writeUint32(chunk, 0, data.length);
  chunk.set(typeBytes, 4);
  chunk.set(data, 8);
  const checksumInput = new Uint8Array(typeBytes.length + data.length);
  checksumInput.set(typeBytes);
  checksumInput.set(data, typeBytes.length);
  writeUint32(chunk, 8 + data.length, crc32(checksumInput));
  return chunk;
}

async function createStreamingPng({
  width,
  height,
  totalCssHeight,
  layoutWidth,
  captureChunk
}) {
  if (typeof CompressionStream === "undefined") {
    throw new Error("当前浏览器不支持超长图片导出，请使用最新版 Chrome 或 Safari");
  }

  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = new Uint8Array(13);
  writeUint32(ihdr, 0, width);
  writeUint32(ihdr, 4, height);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const parts = [signature, pngChunk("IHDR", ihdr)];

  let rawController;
  const rawStream = new ReadableStream({
    start(controller) {
      rawController = controller;
    }
  });
  const compressedStream = rawStream.pipeThrough(new CompressionStream("deflate"));
  const reader = compressedStream.getReader();
  const compressionPromise = (async () => {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(pngChunk("IDAT", value));
    }
  })();

  const scale = width / layoutWidth;
  for (let offset = 0; offset < totalCssHeight; offset += LONG_EXPORT_CHUNK_CSS_HEIGHT) {
    const cssHeight = Math.min(LONG_EXPORT_CHUNK_CSS_HEIGHT, totalCssHeight - offset);
    const targetTop = Math.round(offset * scale);
    const targetBottom = Math.min(
      height,
      Math.round((offset + cssHeight) * scale)
    );
    const targetChunkHeight = Math.max(1, targetBottom - targetTop);
    const canvas = await captureChunk(offset, cssHeight, targetChunkHeight);
    const context = canvas.getContext("2d");
    const rowBytes = width * 4;
    const batchRows = 64;

    for (let y = 0; y < targetChunkHeight; y += batchRows) {
      const rows = Math.min(batchRows, targetChunkHeight - y);
      const pixels = context.getImageData(0, y, width, rows).data;
      const scanlines = new Uint8Array(rows * (rowBytes + 1));
      for (let row = 0; row < rows; row += 1) {
        const targetOffset = row * (rowBytes + 1);
        scanlines[targetOffset] = 0;
        scanlines.set(
          pixels.subarray(row * rowBytes, (row + 1) * rowBytes),
          targetOffset + 1
        );
      }
      rawController.enqueue(scanlines);
    }
  }

  rawController.close();
  await compressionPromise;
  parts.push(pngChunk("IEND"));
  return new Blob(parts, { type: "image/png" });
}

async function exportInBrowser() {
  const viewport = document.createElement("div");
  viewport.className = "client-export-viewport";
  const exportPage = document.createElement("div");
  const content = renderCurrentContent();
  const renderedContent = content && shouldUseChatGptStyles()
    ? `<div class="chatgpt-html">${content}</div>`
    : content;

  exportPage.className = `article client-export-page theme-${state.theme}`;
  const layoutWidth = currentRenderWidth();
  exportPage.style.width = `${layoutWidth}px`;
  exportPage.style.setProperty("--font-size", `${state.fontSize}px`);
  exportPage.style.setProperty("--line-height", state.lineHeight);
  exportPage.style.setProperty("--paragraph-gap", `${state.paragraphGap}px`);
  exportPage.innerHTML =
    renderedContent ||
    `<p class="empty-preview">${state.contentMode === "html" ? "粘贴 GPT 回答的 HTML 源码" : "开始输入 Markdown"}</p>`;
  viewport.style.width = `${layoutWidth}px`;
  viewport.appendChild(exportPage);
  document.body.appendChild(viewport);

  try {
    await document.fonts?.ready;
    await waitForPageImages(exportPage);
    const width = layoutWidth;
    const totalCssHeight = Math.max(1, exportPage.scrollHeight);
    const targetWidth = currentOutputWidth();
    const targetHeight = Math.max(
      1,
      Math.round(totalCssHeight * (targetWidth / layoutWidth))
    );
    const backgroundColor = getComputedStyle(exportPage).backgroundColor;

    if (targetHeight > MAX_SINGLE_IMAGE_HEIGHT) {
      const blob = await createStreamingPng({
        width: targetWidth,
        height: targetHeight,
        totalCssHeight,
        layoutWidth,
        captureChunk: async (offset, cssHeight, targetChunkHeight) => {
          viewport.style.height = `${cssHeight}px`;
          exportPage.style.transform = `translateY(-${offset}px)`;
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const dataUrl = await toPng(viewport, {
            width: layoutWidth,
            height: cssHeight,
            pixelRatio: targetWidth / layoutWidth,
            cacheBust: true,
            backgroundColor,
            skipAutoScale: true,
            style: {
              position: "fixed",
              top: "0",
              left: "0",
              zIndex: "1",
              opacity: "1"
            }
          });
          const image = await decodeImageBlob(await (await fetch(dataUrl)).blob());
          const canvas = document.createElement("canvas");
          canvas.width = targetWidth;
          canvas.height = targetChunkHeight;
          const context = canvas.getContext("2d");
          context.imageSmoothingEnabled = true;
          context.imageSmoothingQuality = "high";
          context.drawImage(image, 0, 0, targetWidth, targetChunkHeight);
          return canvas;
        }
      });
      downloadBlob(blob, "png");
      return { long: true, extension: "png" };
    }

    viewport.style.height = `${totalCssHeight}px`;
    exportPage.style.transform = "none";
    const options = {
      width,
      height: totalCssHeight,
      pixelRatio: 3,
      cacheBust: true,
      backgroundColor,
      skipAutoScale: true,
      style: {
        position: "fixed",
        top: "0",
        left: "0",
        zIndex: "1",
        opacity: "1"
      }
    };
    const dataUrl = state.format === "jpg"
      ? await toJpeg(viewport, { ...options, quality: 0.92 })
      : await toPng(viewport, options);
    let blob = await (await fetch(dataUrl)).blob();
    if (targetWidth !== width * 3) {
      blob = await resizeImageBlob(blob, targetWidth, state.format);
    }
    downloadBlob(blob);
    return { long: false, extension: state.format };
  } finally {
    viewport.remove();
  }
}

editor.addEventListener("input", () => {
  setCurrentSource(editor.value);
  render();
});

editor.addEventListener("keydown", (event) => {
  if (event.key === "Tab") {
    event.preventDefault();
    replaceSelection("  ");
    return;
  }

  if (!(event.metaKey || event.ctrlKey)) return;
  const key = event.key.toLowerCase();
  if (state.contentMode === "markdown" && key === "b") {
    event.preventDefault();
    applyFormat("bold");
  } else if (state.contentMode === "markdown" && key === "i") {
    event.preventDefault();
    applyFormat("italic");
  } else if (state.contentMode === "markdown" && key === "k") {
    event.preventDefault();
    applyFormat("link");
  } else if (key === "s") {
    event.preventDefault();
    clearTimeout(saveTimer);
    persistState();
    toast("已保存到本地", "success");
  }
});

editor.addEventListener("paste", async (event) => {
  const plainText = event.clipboardData?.getData("text/plain") || "";
  const htmlText = event.clipboardData?.getData("text/html") || "";
  const chatgptText = isChatGptHtmlSource(plainText)
    ? plainText
    : isChatGptHtmlSource(htmlText)
      ? htmlText
      : "";
  if (chatgptText) {
    event.preventDefault();
    if (state.contentMode === "html") {
      const start = editor.selectionStart;
      const end = editor.selectionEnd;
      state.html = `${state.html.slice(0, start)}${chatgptText}${state.html.slice(end)}`;
    } else {
      state.html = chatgptText;
      state.contentMode = "html";
    }
    state.htmlStyleMode = "preserve";
    editor.value = state.html;
    render();
    toast("已识别 ChatGPT HTML，并启用原样式适配", "success");
    return;
  }

  const images = [...(event.clipboardData?.files || [])].filter((file) => file.type.startsWith("image/"));
  if (!images.length) return;
  event.preventDefault();
  await insertImageFiles(images);
});

$$("[data-format]").forEach((button) => {
  button.addEventListener("click", () => applyFormat(button.dataset.format));
});

$("#fileInput").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (file) await readMarkdownFile(file);
  event.target.value = "";
});

$("#imageInput").addEventListener("change", async (event) => {
  await insertImageFiles(event.target.files || []);
  event.target.value = "";
});

$("#copyBtn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(currentSource());
    toast(`${state.contentMode === "html" ? "HTML" : "Markdown"} 已复制`, "success");
  } catch {
    toast("无法访问剪贴板", "error");
  }
});

$("#clearBtn").addEventListener("click", () => {
  if (!currentSource().trim()) return;
  const sourceName = state.contentMode === "html" ? "HTML" : "Markdown";
  if (!window.confirm(`清空当前 ${sourceName} 内容？此操作无法撤销。`)) return;
  editor.value = "";
  setCurrentSource("");
  render();
  editor.focus();
  toast("内容已清空", "success");
});

$("#resetBtn").addEventListener("click", () => {
  if (state.workspace === "redactor") {
    if (!redactor.hasImage()) return;
    if (!window.confirm("移除当前图片和所有遮罩？")) return;
    redactor.reset();
    toast("已移除当前图片", "success");
    return;
  }
  if (state.contentMode === "html") {
    if (!state.html.trim()) return;
    if (!window.confirm("清空当前 HTML 内容？此操作无法撤销。")) return;
    state.html = "";
    editor.value = "";
    render();
    toast("HTML 内容已清空", "success");
    return;
  }
  if (!window.confirm("恢复示例内容？当前编辑内容会被替换。")) return;
  editor.value = sample;
  state.markdown = sample;
  render();
  toast("已恢复示例内容", "success");
});

$("#workspaceSwitch").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-workspace]");
  if (button) setWorkspace(button.dataset.workspace);
});

$("#contentModeSwitch").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-content-mode]");
  if (button) setContentMode(button.dataset.contentMode);
});

$("#htmlStyleSwitch").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-html-style]");
  if (button) setHtmlStyleMode(button.dataset.htmlStyle);
});

$("#modeSwitch").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-mode]");
  if (!button) return;
  state.mode = button.dataset.mode;
  syncControls();
  updatePreviewMetrics();
  schedulePersist();
});

$("#renderWidthInput").addEventListener("input", (event) => {
  const digits = event.target.value.replace(/\D/g, "");
  if (digits !== event.target.value) event.target.value = digits;
  const value = Number(digits);
  if (!Number.isFinite(value) || value < MIN_RENDER_WIDTH || value > MAX_RENDER_WIDTH) return;
  state.renderWidth = Math.round(value);
  $("#outputWidthValue").textContent = `${state.renderWidth.toLocaleString()} px`;
  updatePreviewMetrics();
  schedulePersist();
});

$("#renderWidthInput").addEventListener("click", (event) => {
  event.target.select();
});

$("#renderWidthInput").addEventListener("change", (event) => {
  state.renderWidth = Math.round(
    clamp(Number(event.target.value) || DEFAULT_RENDER_WIDTH, MIN_RENDER_WIDTH, MAX_RENDER_WIDTH)
  );
  syncControls();
  updatePreviewMetrics();
  schedulePersist();
});

$("#renderWidthInput").addEventListener("keydown", (event) => {
  if (event.key === "Enter") event.target.blur();
});

$("#formatSwitch").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-format]");
  if (!button) return;
  state.format = button.dataset.format;
  syncControls();
  schedulePersist();
});

$$(".theme-option").forEach((button) => {
  button.addEventListener("click", () => {
    state.theme = button.dataset.theme;
    previewPage.className = `phone-screen theme-${state.theme}`;
    syncControls();
    schedulePersist();
  });
});

[
  ["fontSize", "fontSize"],
  ["lineHeight", "lineHeight"],
  ["paragraphGap", "paragraphGap"]
].forEach(([id, key]) => {
  $(`#${id}`).addEventListener("input", (event) => {
    state[key] = Number(event.target.value);
    previewPage.style.setProperty(
      id === "fontSize" ? "--font-size" : id === "lineHeight" ? "--line-height" : "--paragraph-gap",
      id === "fontSize" || id === "paragraphGap" ? `${state[key]}px` : state[key]
    );
    syncControls();
    updatePreviewMetrics();
    schedulePersist();
  });
});

$("#zoomOutBtn").addEventListener("click", () => setZoom(state.zoom - 0.1));
$("#zoomInBtn").addEventListener("click", () => setZoom(state.zoom + 0.1));
$("#fitBtn").addEventListener("click", fitPreview);

$$(".mobile-tab").forEach((button) => {
  button.addEventListener("click", () => setMobileView(button.dataset.mobileView));
});

$("#settingsToggle").addEventListener("click", () => {
  const content = $("#settingsContent");
  const expanded = content.hidden;
  content.hidden = !expanded;
  $("#settingsToggle").setAttribute("aria-expanded", String(expanded));
  $("#settingsToggle").classList.toggle("collapsed", !expanded);
});

const panelSplitter = $("#panelSplitter");
let splitterDrag = null;

panelSplitter.addEventListener("pointerdown", (event) => {
  if (window.innerWidth <= 860) return;
  splitterDrag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startWidth: $(".editor-workspace").getBoundingClientRect().width
  };
  panelSplitter.setPointerCapture(event.pointerId);
  document.body.classList.add("is-resizing");
  event.preventDefault();
});

panelSplitter.addEventListener("pointermove", (event) => {
  if (!splitterDrag || splitterDrag.pointerId !== event.pointerId) return;
  const delta = event.clientX - splitterDrag.startX;
  applyEditorWidth(splitterDrag.startWidth - delta);
});

function endSplitterDrag(event) {
  if (!splitterDrag || splitterDrag.pointerId !== event.pointerId) return;
  splitterDrag = null;
  document.body.classList.remove("is-resizing");
  persistState();
}

panelSplitter.addEventListener("pointerup", endSplitterDrag);
panelSplitter.addEventListener("pointercancel", endSplitterDrag);

panelSplitter.addEventListener("dblclick", () => {
  applyEditorWidth(DEFAULT_EDITOR_WIDTH, true);
});

panelSplitter.addEventListener("keydown", (event) => {
  const step = event.shiftKey ? 72 : 24;
  if (event.key === "ArrowLeft") {
    event.preventDefault();
    applyEditorWidth(state.editorWidth + step, true);
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    applyEditorWidth(state.editorWidth - step, true);
  } else if (event.key === "Home") {
    event.preventDefault();
    applyEditorWidth(MIN_EDITOR_WIDTH, true);
  } else if (event.key === "End") {
    event.preventDefault();
    applyEditorWidth(maxEditorWidth(), true);
  }
});

let dragDepth = 0;
window.addEventListener("dragenter", (event) => {
  if (!event.dataTransfer?.types.includes("Files")) return;
  event.preventDefault();
  dragDepth += 1;
  isDropActive = true;
  $("#dropOverlay").classList.add("visible");
  $("#dropOverlay").setAttribute("aria-hidden", "false");
});

window.addEventListener("dragover", (event) => {
  if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
});

window.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) {
    isDropActive = false;
    $("#dropOverlay").classList.remove("visible");
    $("#dropOverlay").setAttribute("aria-hidden", "true");
  }
});

window.addEventListener("drop", async (event) => {
  event.preventDefault();
  dragDepth = 0;
  isDropActive = false;
  $("#dropOverlay").classList.remove("visible");
  $("#dropOverlay").setAttribute("aria-hidden", "true");

  const files = [...(event.dataTransfer?.files || [])];
  if (!files.length) return;
  if (state.workspace === "redactor") {
    await redactor.loadFiles(files);
    return;
  }

  const sourceFile = files.find((file) => /\.(md|markdown|txt|html|htm)$/i.test(file.name));
  if (sourceFile) {
    await readMarkdownFile(sourceFile);
    return;
  }
  await insertImageFiles(files);
});

$("#exportBtn").addEventListener("click", async () => {
  if (state.workspace === "redactor") {
    if (!redactor.hasImage()) {
      toast("请先上传图片", "error");
      return;
    }

    exportButton.disabled = true;
    exportButton.classList.add("loading");
    exportButton.innerHTML = '<i data-lucide="loader-circle"></i><span>正在导出</span>';
    hydrateIcons();

    try {
      const result = await redactor.exportImage();
      toast(`脱敏图片已导出（${result.width} × ${result.height}）`, "success");
    } catch (error) {
      toast(error.message || "图片导出失败", "error");
    } finally {
      restoreExportButton();
    }
    return;
  }

  if (!currentSource().trim()) {
    toast("请先输入内容", "error");
    return;
  }

  exportButton.disabled = true;
  exportButton.innerHTML = '<i data-lucide="loader-circle"></i><span>正在生成</span>';
  hydrateIcons();
  exportButton.classList.add("loading");

  try {
    let response;
    let successMessage = "长图已生成";
    try {
      response = await fetch("/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          markdown: state.markdown,
          html: state.html,
          contentType: state.contentMode,
          htmlStyleMode: state.htmlStyleMode,
          title: documentTitle(),
          theme: state.theme,
          fontSize: state.fontSize,
          lineHeight: state.lineHeight,
          paragraphGap: state.paragraphGap,
          mode: state.mode,
          format: state.format,
          renderWidth: currentRenderWidth()
        })
      });
    } catch {
      const result = await exportInBrowser();
      toast(result.long ? "超长文章已导出为 PNG 长图" : "长图已生成", "success");
      return;
    }

    if (response.ok) {
      const actualWidth = Number(response.headers.get("X-Image-Width"));
      if (actualWidth && actualWidth < currentOutputWidth()) {
        successMessage = `JPEG 高度受限，已自动输出 ${actualWidth}px 宽长图`;
      }
      downloadBlob(await response.blob());
    } else {
      const contentType = response.headers.get("Content-Type") || "";
      if (contentType.includes("application/json")) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "本地导出服务返回错误");
      }
      const result = await exportInBrowser();
      successMessage = result.long ? "超长文章已导出为 PNG 长图" : "长图已生成";
    }

    toast(successMessage, "success");
  } catch (error) {
    toast(error.message || "导出失败", "error");
  } finally {
    restoreExportButton();
  }
});

const resizeObserver = new ResizeObserver(() => updatePreviewMetrics());
resizeObserver.observe(previewPage);
resizeObserver.observe(previewContent);

window.addEventListener("resize", () => {
  applyEditorWidth(state.editorWidth);
  updatePreviewMetrics();
});

applyEditorWidth(state.editorWidth);
setWorkspace(state.workspace, false);
setContentMode(state.contentMode, false);
renderContent();
setSaveStatus("saved");
