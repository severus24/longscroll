import express from "express";
import MarkdownIt from "markdown-it";
import taskLists from "markdown-it-task-lists";
import sanitizeHtml from "sanitize-html";
import { chromium } from "playwright";
import sharp from "sharp";
import { execFile } from "node:child_process";
import { existsSync, readFileSync, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const distDir = path.join(rootDir, "dist");
const articleCss = readFileSync(path.join(rootDir, "src/article.css"), "utf8");
const chatgptCss = readFileSync(path.join(rootDir, "src/chatgpt.css"), "utf8");
const ocrScript = path.join(__dirname, "ocr.swift");
const execFileAsync = promisify(execFile);
const app = express();
const PORT = Number(process.env.LONGSHOT_API_PORT) || 4174;
const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
const SAFE_STYLE_VALUE = /^(?!.*(?:url\s*\(|expression\s*\(|javascript:|@import|behavior\s*:|-moz-binding)).+$/i;

app.use(express.json({ limit: "60mb" }));

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: false,
  typographer: false
});
md.use(taskLists, { enabled: false, label: true });

const allowedTags = sanitizeHtml.defaults.allowedTags.concat([
  "img",
  "h1",
  "h2",
  "h3",
  "h4",
  "hr",
  "del",
  "details",
  "summary",
  "input",
  "label",
  "math",
  "semantics",
  "annotation",
  "mrow",
  "mfrac",
  "msqrt",
  "mroot",
  "mstyle",
  "merror",
  "mpadded",
  "mphantom",
  "mfenced",
  "menclose",
  "msub",
  "msup",
  "msubsup",
  "munder",
  "mover",
  "munderover",
  "mmultiscripts",
  "mprescripts",
  "none",
  "mi",
  "mn",
  "mo",
  "mtext",
  "mspace",
  "ms",
  "mtable",
  "mtr",
  "mtd",
  "mlabeledtr"
]);

const allowedAttributes = {
  ...sanitizeHtml.defaults.allowedAttributes,
  a: ["href", "name", "target", "rel"],
  img: ["src", "alt", "title", "width", "height"],
  code: ["class"],
  input: ["type", "checked", "disabled", "class"],
  label: ["for", "class"],
  ul: ["class"],
  li: ["class"],
  label: ["class", "for"],
  th: ["colspan", "rowspan", "align", "scope"],
  td: ["colspan", "rowspan", "align"]
};

const preservedHtmlAttributes = {
  ...allowedAttributes,
  "*": [
    "class",
    "style",
    "data-*",
    "encoding",
    "display",
    "xmlns",
    "mathvariant",
    "stretchy",
    "fence",
    "separator",
    "lspace",
    "rspace",
    "accent",
    "accentunder",
    "columnalign",
    "columnspacing",
    "columnlines",
    "rowalign",
    "rowspacing",
    "rowlines",
    "columnspan",
    "rowspan",
    "scriptlevel",
    "displaystyle",
    "movablelimits",
    "symmetric",
    "minsize",
    "maxsize",
    "largeop",
    "linethickness",
    "form",
    "notation",
    "width",
    "height",
    "depth",
    "voffset",
    "mathcolor",
    "mathbackground",
    "dir"
  ]
};

const allowedInlineStyles = {
  "*": {
    "--markdown-link-color": [SAFE_STYLE_VALUE],
    "--puik-portal-zoom": [SAFE_STYLE_VALUE],
    "--color-border": [SAFE_STYLE_VALUE],
    "--color-border-subtle": [SAFE_STYLE_VALUE],
    "--color-text-secondary": [SAFE_STYLE_VALUE],
    "--color-surface-secondary": [SAFE_STYLE_VALUE],
    "--color-surface-tertiary": [SAFE_STYLE_VALUE],
    "--color-background-info-surface": [SAFE_STYLE_VALUE],
    "--theme-user-msg-bg": [SAFE_STYLE_VALUE],
    "--dil-radius-md": [SAFE_STYLE_VALUE],
    "--dil-radius-lg": [SAFE_STYLE_VALUE],
    "--dil-radius-xl": [SAFE_STYLE_VALUE],
    "--dil-radius-2xl": [SAFE_STYLE_VALUE],
    "--dil-image-loading-light-bg": [SAFE_STYLE_VALUE],
    "--w-box-gutter-block-end": [SAFE_STYLE_VALUE],
    "--w-box-gutter-block-start": [SAFE_STYLE_VALUE],
    "--w-box-gutter-inline-end": [SAFE_STYLE_VALUE],
    "--w-box-gutter-inline-start": [SAFE_STYLE_VALUE],
    "--spacing": [SAFE_STYLE_VALUE],
    "--divider-color": [SAFE_STYLE_VALUE],
    "--divider-size": [SAFE_STYLE_VALUE],
    "--smoothing-background-color": [SAFE_STYLE_VALUE],
    "--loading-block-duration": [SAFE_STYLE_VALUE],
    "--d-list-row-gap": [SAFE_STYLE_VALUE],
    "--gray-400": [SAFE_STYLE_VALUE],
    "--white": [SAFE_STYLE_VALUE],
    "--color-text-prose": [SAFE_STYLE_VALUE],
    "--w-box-flex-in-row": [SAFE_STYLE_VALUE],
    "--grid-item-column": [SAFE_STYLE_VALUE],
    "--grid-item-row": [SAFE_STYLE_VALUE],
    "--shiki-light": [SAFE_STYLE_VALUE],
    "--shiki-dark": [SAFE_STYLE_VALUE],
    "--shiki-light-bg": [SAFE_STYLE_VALUE],
    "--shiki-dark-bg": [SAFE_STYLE_VALUE],
    color: [SAFE_STYLE_VALUE],
    background: [SAFE_STYLE_VALUE],
    "background-color": [SAFE_STYLE_VALUE],
    font: [SAFE_STYLE_VALUE],
    "font-size": [SAFE_STYLE_VALUE],
    "font-weight": [SAFE_STYLE_VALUE],
    "font-style": [SAFE_STYLE_VALUE],
    "line-height": [SAFE_STYLE_VALUE],
    "letter-spacing": [SAFE_STYLE_VALUE],
    "text-align": [SAFE_STYLE_VALUE],
    "text-decoration": [SAFE_STYLE_VALUE],
    "text-transform": [SAFE_STYLE_VALUE],
    "white-space": [SAFE_STYLE_VALUE],
    margin: [SAFE_STYLE_VALUE],
    "margin-top": [SAFE_STYLE_VALUE],
    "margin-right": [SAFE_STYLE_VALUE],
    "margin-bottom": [SAFE_STYLE_VALUE],
    "margin-left": [SAFE_STYLE_VALUE],
    padding: [SAFE_STYLE_VALUE],
    "padding-top": [SAFE_STYLE_VALUE],
    "padding-right": [SAFE_STYLE_VALUE],
    "padding-bottom": [SAFE_STYLE_VALUE],
    "padding-left": [SAFE_STYLE_VALUE],
    border: [SAFE_STYLE_VALUE],
    "border-color": [SAFE_STYLE_VALUE],
    "border-style": [SAFE_STYLE_VALUE],
    "border-width": [SAFE_STYLE_VALUE],
    "border-radius": [SAFE_STYLE_VALUE],
    "border-start-start-radius": [SAFE_STYLE_VALUE],
    "border-start-end-radius": [SAFE_STYLE_VALUE],
    "border-end-start-radius": [SAFE_STYLE_VALUE],
    "border-end-end-radius": [SAFE_STYLE_VALUE],
    "border-left": [SAFE_STYLE_VALUE],
    "border-top": [SAFE_STYLE_VALUE],
    "border-right": [SAFE_STYLE_VALUE],
    "border-bottom": [SAFE_STYLE_VALUE],
    display: [SAFE_STYLE_VALUE],
    gap: [SAFE_STYLE_VALUE],
    width: [SAFE_STYLE_VALUE],
    "min-width": [SAFE_STYLE_VALUE],
    "max-width": [SAFE_STYLE_VALUE],
    height: [SAFE_STYLE_VALUE],
    "min-height": [SAFE_STYLE_VALUE],
    "max-height": [SAFE_STYLE_VALUE],
    "overflow-x": [SAFE_STYLE_VALUE],
    overflow: [SAFE_STYLE_VALUE],
    "vertical-align": [SAFE_STYLE_VALUE],
    "padding-block": [SAFE_STYLE_VALUE],
    "padding-block-start": [SAFE_STYLE_VALUE],
    "padding-block-end": [SAFE_STYLE_VALUE],
    "padding-inline": [SAFE_STYLE_VALUE],
    "padding-inline-start": [SAFE_STYLE_VALUE],
    "padding-inline-end": [SAFE_STYLE_VALUE],
    "margin-block": [SAFE_STYLE_VALUE],
    "margin-block-start": [SAFE_STYLE_VALUE],
    "margin-block-end": [SAFE_STYLE_VALUE],
    "margin-inline": [SAFE_STYLE_VALUE],
    "margin-inline-start": [SAFE_STYLE_VALUE],
    "margin-inline-end": [SAFE_STYLE_VALUE],
    "aspect-ratio": [SAFE_STYLE_VALUE],
    flex: [SAFE_STYLE_VALUE],
    "flex-grow": [SAFE_STYLE_VALUE],
    "flex-shrink": [SAFE_STYLE_VALUE],
    "flex-basis": [SAFE_STYLE_VALUE],
    "object-fit": [SAFE_STYLE_VALUE],
    "object-position": [SAFE_STYLE_VALUE],
    "table-layout": [SAFE_STYLE_VALUE],
    "border-collapse": [SAFE_STYLE_VALUE],
    "border-spacing": [SAFE_STYLE_VALUE],
    "grid-template-columns": [SAFE_STYLE_VALUE],
    "grid-template-rows": [SAFE_STYLE_VALUE],
    "grid-auto-flow": [SAFE_STYLE_VALUE],
    "grid-auto-columns": [SAFE_STYLE_VALUE],
    "grid-auto-rows": [SAFE_STYLE_VALUE],
    "grid-column": [SAFE_STYLE_VALUE],
    "grid-row": [SAFE_STYLE_VALUE],
    "justify-items": [SAFE_STYLE_VALUE],
    "align-items": [SAFE_STYLE_VALUE],
    "font-variant-numeric": [SAFE_STYLE_VALUE],
    "-webkit-line-clamp": [SAFE_STYLE_VALUE],
    "list-style": [SAFE_STYLE_VALUE],
    "list-style-type": [SAFE_STYLE_VALUE]
  }
};

const palettes = {
  dark: {
    bg: "#191b1d",
    fg: "#f3f4f6",
    muted: "#959ba7",
    accent: "#759df1",
    border: "#30343a",
    quote: "#22262c"
  },
  light: {
    bg: "#ffffff",
    fg: "#1d2024",
    muted: "#747b85",
    accent: "#2d61bd",
    border: "#e2e5e8",
    quote: "#f3f5f7"
  },
  paper: {
    bg: "#f3eee4",
    fg: "#2f2b25",
    muted: "#7d7467",
    accent: "#7b5b3d",
    border: "#dbd1c2",
    quote: "#e8dfd1"
  },
  blue: {
    bg: "#f5f8ff",
    fg: "#1d2940",
    muted: "#71809a",
    accent: "#245eca",
    border: "#d9e3f5",
    quote: "#e9f0fc"
  }
};

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function extractHtmlBody(html) {
  const source = String(html || "");
  const match = source.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  return match ? match[1] : source;
}

function isChatGptHtmlSource(value) {
  return /data-markdown-text-style=["']assistant-message["']|data-d-component=["']title["']/i.test(
    String(value || "")
  );
}

function chatgptTransformTags(tagName, attributes) {
  if (tagName !== "button") return { tagName, attribs: attributes };
  const component = attributes["data-d-component"];
  if (component === "checkbox") {
    return {
      tagName: "span",
      attribs: {
        class: "chatgpt-checkbox",
        "data-d-component": "checkbox",
        "data-state":
          attributes["aria-checked"] === "true" ||
          attributes["data-state"] === "checked"
            ? "checked"
            : "unchecked"
      }
    };
  }
  if (component === "button") {
    const staticAttributes = {
      class: "chatgpt-button",
      "data-d-component": "button"
    };
    ["data-color", "data-variant", "data-size", "data-pill", "data-block"].forEach(
      (name) => {
        if (attributes[name] !== undefined) staticAttributes[name] = attributes[name];
      }
    );
    return { tagName: "span", attribs: staticAttributes };
  }
  return {
    tagName: "span",
    attribs: {
      class: "chatgpt-removed",
      "data-d-component": component || ""
    }
  };
}

function chatgptExclusiveFilter(frame) {
  const attributes = frame.attribs || {};
  if (frame.tag === "button") {
    const component = attributes["data-d-component"];
    return component !== "checkbox" && component !== "button";
  }
  if (
    frame.tag === "p" &&
    !String(frame.text || "").trim() &&
    !(frame.mediaChildren || []).length
  ) {
    return true;
  }
  if (
    attributes["data-d-image-loading"] !== undefined ||
    attributes["data-d-component"] === "pressable" ||
    attributes["data-d-component"] === "popover-trigger" ||
    (attributes["aria-hidden"] === "true" &&
      attributes["data-d-marker"] === undefined) ||
    attributes.hidden !== undefined
  ) {
    return true;
  }
  const classes = String(attributes.class || "").split(/\s+/);
  return classes.some((name) =>
    ["qQKacKL6", "TDEhyb5K", "sw1xXdtI", "oCs05XOp", "lGemzxn0"].includes(name) ||
      name === "katex-html"
  );
}

function renderContent({
  markdown = "",
  html = "",
  contentType = "markdown",
  htmlStyleMode = "theme"
}) {
  if (contentType === "html") {
    const preserveStyles = htmlStyleMode === "preserve";
    const source = extractHtmlBody(html);
    const chatgpt = preserveStyles && isChatGptHtmlSource(source);
    const content = sanitizeHtml(source, {
      allowedTags,
      allowedAttributes: preserveStyles ? preservedHtmlAttributes : allowedAttributes,
      allowedSchemes: ["http", "https", "mailto", "data"],
      allowedStyles: preserveStyles ? allowedInlineStyles : {},
      exclusiveFilter: preserveStyles ? chatgptExclusiveFilter : undefined,
      transformTags: preserveStyles ? { button: chatgptTransformTags } : undefined,
      disallowedTagsMode: "discard"
    });
    return chatgpt ? `<div class="chatgpt-html">${content}</div>` : content;
  }

  const rendered = md.render(String(markdown || ""));
  return sanitizeHtml(rendered, {
    allowedTags,
    allowedAttributes,
    allowedSchemes: ["http", "https", "mailto", "data"],
    disallowedTagsMode: "discard"
  });
}

function buildDocument({
  markdown,
  html,
  contentType,
  htmlStyleMode,
  title,
  theme = "dark",
  fontSize = 16,
  lineHeight = 1.75,
  paragraphGap = 22,
  renderWidth = 440
}) {
  const content = renderContent({
    markdown,
    html,
    contentType,
    htmlStyleMode
  });
  const includeChatGptCss = content.includes('class="chatgpt-html"');
  const palette = palettes[theme] || palettes.dark;
  const safeTitle = escapeHtml(title || "未命名长图");
  const size = clamp(Number(fontSize) || 16, 13, 22);
  const leading = clamp(Number(lineHeight) || 1.75, 1.35, 2.1);
  const gap = clamp(Number(paragraphGap) || 22, 8, 40);
  const layoutWidth = Math.round(clamp(Number(renderWidth) || 440, 320, 2400));

  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
    <title>${safeTitle}</title>
    <style>
      *{box-sizing:border-box}
      :root{
        --bg:${palette.bg};
        --fg:${palette.fg};
        --muted:${palette.muted};
        --accent:${palette.accent};
        --border:${palette.border};
        --quote:${palette.quote};
        --font-size:${size}px;
        --line-height:${leading};
        --paragraph-gap:${gap}px;
      }
      html,body{margin:0;padding:0;width:100%;background:var(--bg);color:var(--fg);-webkit-text-size-adjust:100%}
      body{width:${layoutWidth}px;overflow-x:hidden}
      .article{width:${layoutWidth}px;min-height:100vh;margin:0 auto;padding:32px 20px 64px}
      ${articleCss}
      ${includeChatGptCss ? chatgptCss : ""}
    </style>
  </head>
  <body class="theme-${theme}">
    <main class="article">${content}</main>
  </body>
</html>`;
}

function parseImageDataUrl(value) {
  const match = String(value || "").match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([\s\S]+)$/);
  if (!match) return null;
  const buffer = Buffer.from(match[2], "base64");
  const extension = match[1] === "image/png"
    ? ".png"
    : match[1] === "image/webp"
      ? ".webp"
      : ".jpg";
  return { buffer, extension };
}

function safeFilename(title, extension) {
  const name = String(title || "longshot")
    .replace(/[\\/:*?"<>|]/g, "_")
    .slice(0, 60);
  return `attachment; filename*=UTF-8''${encodeURIComponent(name)}.${extension}`;
}

app.get("/api/health", (_request, response) => {
  response.json({ ok: true });
});

app.post("/api/ocr", async (request, response) => {
  let tempDir;

  try {
    if (process.platform !== "darwin") {
      response.status(501).json({ error: "本机 OCR 当前仅支持 macOS。" });
      return;
    }

    const parsed = parseImageDataUrl(request.body?.image);
    if (!parsed || parsed.buffer.length === 0) {
      response.status(400).json({ error: "没有收到可识别的图片。" });
      return;
    }
    if (parsed.buffer.length > MAX_IMAGE_BYTES) {
      response.status(413).json({ error: "图片超过 30 MB，无法进行文字识别。" });
      return;
    }

    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "longscroll-ocr-"));
    const imagePath = path.join(tempDir, `source${parsed.extension}`);
    await fs.writeFile(imagePath, parsed.buffer);

    const swiftPath = process.env.LONGSHOT_SWIFT_PATH || "/usr/bin/swift";
    const { stdout } = await execFileAsync(swiftPath, [ocrScript, imagePath], {
      maxBuffer: 12 * 1024 * 1024,
      timeout: 90_000
    });
    response.type("application/json").send(stdout);
  } catch (error) {
    console.error(error);
    response.status(500).json({
      error: `文字识别失败：${error?.stderr?.toString().trim() || error?.message || "未知错误"}`
    });
  } finally {
    if (tempDir) await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
});

app.post("/api/redact-image", async (request, response) => {
  try {
    const parsed = parseImageDataUrl(request.body?.image);
    if (!parsed || parsed.buffer.length === 0) {
      response.status(400).json({ error: "没有可导出的图片。" });
      return;
    }
    if (parsed.buffer.length > MAX_IMAGE_BYTES) {
      response.status(413).json({ error: "图片超过 30 MB，无法导出。" });
      return;
    }

    const format = request.body?.format === "jpg" ? "jpg" : "png";
    const metadata = await sharp(parsed.buffer).metadata();
    const orientation = Number(metadata.orientation) || 1;
    const rotated = orientation >= 5 && orientation <= 8;
    const orientedWidth = rotated ? metadata.height : metadata.width;
    const orientedHeight = rotated ? metadata.width : metadata.height;
    if (!orientedWidth || !orientedHeight) {
      response.status(400).json({ error: "图片尺寸无效。" });
      return;
    }

    let scale = 1;
    const maxDimension = Math.max(orientedWidth, orientedHeight);
    if (format === "jpg" && maxDimension > 65_000) {
      scale = 65_000 / maxDimension;
    }
    const targetWidth = Math.max(1, Math.round(orientedWidth * scale));
    const targetHeight = Math.max(1, Math.round(orientedHeight * scale));
    const masks = Array.isArray(request.body?.masks)
      ? request.body.masks.slice(0, 1_000)
      : [];
    const rects = masks.map((mask) => {
      const x = clamp(Number(mask?.x) || 0, 0, 1) * targetWidth;
      const y = clamp(Number(mask?.y) || 0, 0, 1) * targetHeight;
      const width = clamp(Number(mask?.width) || 0, 0, 1) * targetWidth;
      const height = clamp(Number(mask?.height) || 0, 0, 1) * targetHeight;
      return `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${width.toFixed(2)}" height="${height.toFixed(2)}" fill="#000"/>`;
    }).join("");
    const overlay = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${targetWidth}" height="${targetHeight}" viewBox="0 0 ${targetWidth} ${targetHeight}">${rects}</svg>`
    );

    let pipeline = sharp(parsed.buffer).rotate();
    if (scale !== 1) {
      pipeline = pipeline.resize({
        width: targetWidth,
        height: targetHeight,
        fit: "fill"
      });
    }
    if (rects) {
      pipeline = pipeline.composite([{ input: overlay, left: 0, top: 0 }]);
    }

    const output = format === "jpg"
      ? await pipeline.jpeg({ quality: 94, mozjpeg: true }).toBuffer()
      : await pipeline.png().toBuffer();
    response.setHeader("Content-Type", format === "jpg" ? "image/jpeg" : "image/png");
    response.setHeader(
      "Content-Disposition",
      safeFilename(request.body?.title || "redacted", format)
    );
    response.setHeader("X-Image-Width", String(targetWidth));
    response.setHeader("X-Image-Height", String(targetHeight));
    response.send(output);
  } catch (error) {
    console.error(error);
    response.status(500).json({ error: `图片导出失败：${error?.message || "未知错误"}` });
  }
});

app.post("/api/export", async (request, response) => {
  let browser;

  try {
    const {
      markdown = "",
      html = "",
      contentType = "markdown",
      htmlStyleMode = "theme",
      title = "未命名长图",
      theme = "dark",
      fontSize = 16,
      lineHeight = 1.75,
      paragraphGap = 22,
      mode = "device",
      format = "png",
      renderWidth = 440
    } = request.body || {};

    if (!String(contentType === "html" ? html : markdown).trim()) {
      response.status(400).json({ error: "没有可导出的内容。" });
      return;
    }

    const isDevice = mode === "device";
    const layoutWidth = Math.round(
      clamp(isDevice ? 440 : Number(renderWidth) || 800, 320, 2400)
    );
    const documentHtml = buildDocument({
      markdown,
      html,
      contentType,
      htmlStyleMode,
      title,
      theme,
      fontSize,
      lineHeight,
      paragraphGap,
      renderWidth: layoutWidth
    });
    const width = layoutWidth;
    const viewportHeight = 956;
    const deviceScaleFactor = 3;

    browser = await chromium.launch({
      headless: true,
      ...(process.env.LONGSHOT_CHROMIUM_PATH
        ? { executablePath: process.env.LONGSHOT_CHROMIUM_PATH }
        : {})
    });
    const context = await browser.newContext({
      viewport: { width, height: viewportHeight },
      deviceScaleFactor,
      isMobile: isDevice,
      hasTouch: isDevice,
      userAgent: isDevice
        ? "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
        : "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    });

    const page = await context.newPage();
    await page.setContent(documentHtml, { waitUntil: "networkidle", timeout: 45_000 });
    await page.evaluate(async () => {
      if (document.fonts?.ready) await document.fonts.ready;
      const images = Array.from(document.images);
      await Promise.all(images.map((image) => image.decode().catch(() => null)));
    });
    await page.waitForTimeout(120);

    const totalHeight = await page.evaluate(() =>
      Math.max(
        874,
        document.documentElement.scrollHeight,
        document.body.scrollHeight
      )
    );
    const extension = format === "jpg" ? "jpg" : "png";
    const capturedWidth = width * deviceScaleFactor;
    let targetWidth = isDevice ? 1200 : layoutWidth;
    const uncappedOutputHeight = Math.round(
      totalHeight * deviceScaleFactor * (targetWidth / capturedWidth)
    );

    // libjpeg cannot encode a single image taller than 65,535 pixels.
    if (extension === "jpg" && uncappedOutputHeight > 65_000) {
      targetWidth = Math.max(
        1,
        Math.floor(targetWidth * (65_000 / uncappedOutputHeight))
      );
    }

    const outputHeight = Math.round(
      totalHeight * deviceScaleFactor * (targetWidth / capturedWidth)
    );
    const chunks = [];
    const maxScroll = Math.max(0, totalHeight - viewportHeight);

    for (let offset = 0; offset < totalHeight; offset += viewportHeight) {
      const actualScroll = Math.min(offset, maxScroll);
      await page.evaluate((scrollY) => window.scrollTo(0, scrollY), actualScroll);
      await page.waitForTimeout(80);

      const viewportBuffer = await page.screenshot({
        type: "png",
        fullPage: false,
        animations: "disabled"
      });
      const remaining = Math.min(viewportHeight, totalHeight - offset);
      const visibleOffset = offset - actualScroll;
      const cropped = await sharp(viewportBuffer)
        .extract({
          left: 0,
          top: visibleOffset * deviceScaleFactor,
          width: width * deviceScaleFactor,
          height: remaining * deviceScaleFactor
        })
        .png()
        .toBuffer();
      const chunkHeight = Math.max(
        1,
        Math.round(remaining * deviceScaleFactor * (targetWidth / capturedWidth))
      );
      const resized = targetWidth === capturedWidth
        ? cropped
        : await sharp(cropped)
          .resize({ width: targetWidth, height: chunkHeight, fit: "fill" })
          .png()
          .toBuffer();

      chunks.push({
        input: resized,
        left: 0,
        top: Math.round(offset * deviceScaleFactor * (targetWidth / capturedWidth))
      });
    }

    const palette = palettes[theme] || palettes.dark;
    const pngBuffer = await sharp({
      create: {
        width: targetWidth,
        height: outputHeight,
        channels: 4,
        background: palette.bg
      }
    })
      .composite(chunks)
      .png()
      .toBuffer();

    const safeName = String(title || "longshot")
      .replace(/[\\/:*?"<>|]/g, "_")
      .slice(0, 60);
    const output = extension === "jpg"
      ? await sharp(pngBuffer).jpeg({ quality: 92, mozjpeg: true }).toBuffer()
      : pngBuffer;

    response.setHeader("Content-Type", extension === "jpg" ? "image/jpeg" : "image/png");
    response.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}.${extension}`
    );
    response.setHeader("X-Image-Width", String(targetWidth));
    response.setHeader("X-Image-Height", String(outputHeight));
    response.setHeader("X-Export-Mode", isDevice ? "iphone" : "fixed");
    response.send(output);

    await context.close();
  } catch (error) {
    console.error(error);
    const message = error?.message || "";
    response.status(500).json({
      error: message.includes("Executable doesn't exist")
        ? "尚未安装 Playwright Chromium，请运行：npx playwright install chromium"
        : `导出失败：${message || "未知错误"}`
    });
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
});

if (existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get("*", (request, response, next) => {
    if (request.path.startsWith("/api/")) {
      next();
      return;
    }
    response.sendFile(path.join(distDir, "index.html"));
  });
}

app.listen(PORT, "127.0.0.1", () => {
  console.log(`长卷 LONGSCROLL 导出服务: http://127.0.0.1:${PORT}`);
});
