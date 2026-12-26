const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
const MAX_OCR_WIDTH = 2400;
const MAX_OCR_TILE_HEIGHT = 2200;
const MAX_OCR_TILES = 12;
const OCR_TILE_OVERLAP = 140;

let browserOcrWorkerPromise = null;
let browserOcrProgressHandler = null;
let paddleOcrPromise = null;
let jiebaModule = null;
let jiebaPromise = null;

function browserOcrStatusText(message) {
  const status = String(message?.status || "").toLowerCase();
  const progress = Math.round(clamp(Number(message?.progress) || 0, 0, 1) * 100);
  if (status.includes("recognizing text")) {
    return `正在识别文字 ${progress}%`;
  }
  if (status.includes("loading language") || status.includes("initializing")) {
    return `正在加载浏览器 OCR ${progress}%`;
  }
  if (status.includes("loading")) {
    return "正在加载浏览器 OCR";
  }
  return progress > 0 ? `正在准备 OCR ${progress}%` : "正在准备浏览器 OCR";
}

async function getBrowserOcrWorker() {
  if (!browserOcrWorkerPromise) {
    browserOcrWorkerPromise = import("tesseract.js")
      .then(({ createWorker }) =>
        createWorker(["chi_sim", "eng"], 1, {
          logger: (message) => browserOcrProgressHandler?.(message)
        })
      )
      .catch((error) => {
        browserOcrWorkerPromise = null;
        throw error;
      });
  }
  return browserOcrWorkerPromise;
}

async function getPaddleOcr() {
  if (!paddleOcrPromise) {
    paddleOcrPromise = import("@paddleocr/paddleocr-js")
      .then(({ PaddleOCR }) =>
        PaddleOCR.create({
          lang: "ch",
          ocrVersion: "PP-OCRv5",
          ortOptions: {
            backend: "wasm",
            wasmPaths:
              "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/",
            numThreads: 1,
            simd: true
          }
        })
      )
      .catch((error) => {
        paddleOcrPromise = null;
        throw error;
      });
  }
  return paddleOcrPromise;
}

async function getJiebaTokenizer() {
  if (jiebaModule) return jiebaModule;
  if (!jiebaPromise) {
    jiebaPromise = import("jieba-wasm")
      .then(async (module) => {
        const baseUrl =
          (typeof import.meta !== "undefined" && import.meta.env?.BASE_URL) ||
          "/";
        const wasmUrl = new URL(
          `${baseUrl}jieba_rs_wasm_bg.wasm`,
          window.location.origin
        ).href;
        await module.default(wasmUrl);
        jiebaModule = module;
        return module;
      })
      .catch((error) => {
        jiebaPromise = null;
        throw error;
      });
  }
  return jiebaPromise;
}

function visualTextWeight(value) {
  let weight = 0;
  for (const character of String(value || "")) {
    if (/\s/.test(character)) {
      weight += 0.35;
    } else if (character.codePointAt(0) <= 0xff) {
      weight += 0.58;
    } else {
      weight += 1;
    }
  }
  return weight;
}

export function segmentLineTokens(text, box, lineId, tile) {
  const lineText = String(text || "").trim();
  const boxWidth = box.x1 - box.x0;
  const boxHeight = box.y1 - box.y0;
  if (
    !lineText ||
    boxWidth <= 0 ||
    boxHeight <= 0 ||
    !tile.width ||
    !tile.height
  ) {
    return [];
  }

  const pieces = [];
  if (jiebaModule?.tokenize) {
    pieces.push(
      ...jiebaModule
        .tokenize(lineText, "default", true)
        .map((token) => ({
          segment: token.word,
          isWordLike: /[\p{L}\p{N}]/u.test(token.word)
        }))
    );
  } else if (typeof Intl !== "undefined" && Intl.Segmenter) {
    const segmenter = new Intl.Segmenter("zh-CN", { granularity: "word" });
    pieces.push(...segmenter.segment(lineText));
  } else {
    pieces.push(
      ...lineText.split(/(\s+)/).filter(Boolean).map((segment) => ({
        segment,
        isWordLike: !/^\s+$/.test(segment)
      }))
    );
  }

  const tokens = [];
  let cursor = 0;
  let active = null;
  const flush = () => {
    if (active) {
      tokens.push(active);
      active = null;
    }
  };

  for (const piece of pieces) {
    const segment = String(piece.segment || "");
    const weight = visualTextWeight(segment);
    if (!segment) continue;
    if (/^\s+$/.test(segment)) {
      flush();
      cursor += weight;
      continue;
    }
    if (piece.isWordLike) {
      flush();
      active = {
        text: segment,
        start: cursor,
        end: cursor + weight
      };
    } else if (active) {
      active.text += segment;
      active.end = cursor + weight;
    } else {
      active = {
        text: segment,
        start: cursor,
        end: cursor + weight
      };
    }
    cursor += weight;
  }
  flush();

  const totalWeight = Math.max(cursor, 0.001);
  return tokens.map((token) => ({
    text: token.text,
    x: (box.x0 + (token.start / totalWeight) * boxWidth) / tile.width,
    y: box.y0 / tile.height,
    width: Math.max(
      0.001,
      ((token.end - token.start) / totalWeight) * boxWidth / tile.width
    ),
    height: boxHeight / tile.height,
    line: lineId,
    lineText
  }));
}

function polygonBoundingBox(poly) {
  if (!Array.isArray(poly) || !poly.length) return null;
  const xs = [];
  const ys = [];
  for (const point of poly) {
    if (!Array.isArray(point) || point.length < 2) continue;
    xs.push(Number(point[0]));
    ys.push(Number(point[1]));
  }
  if (!xs.length || !ys.length) return null;
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const x1 = Math.max(...xs);
  const y1 = Math.max(...ys);
  if (![x0, y0, x1, y1].every(Number.isFinite)) return null;
  return { x0, y0, x1, y1 };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("图片读取失败"));
    reader.readAsDataURL(file);
  });
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("图片无法解码，请换一张 PNG、JPEG 或 WebP 图片"));
    image.src = url;
  });
}

function createOcrTiles(image) {
  const scale = Math.min(1, MAX_OCR_WIDTH / image.naturalWidth);
  const outputWidth = Math.max(1, Math.round(image.naturalWidth * scale));
  const outputHeight = Math.max(1, Math.round(image.naturalHeight * scale));
  const tileCount = Math.min(
    MAX_OCR_TILES,
    Math.max(1, Math.ceil(outputHeight / MAX_OCR_TILE_HEIGHT))
  );
  const baseTileHeight = Math.ceil(outputHeight / tileCount);
  const overlap = tileCount > 1
    ? Math.min(OCR_TILE_OVERLAP, Math.floor(baseTileHeight * 0.15))
    : 0;
  const tileHeight = tileCount > 1
    ? Math.ceil((outputHeight + (tileCount - 1) * overlap) / tileCount)
    : outputHeight;
  const tiles = [];

  for (let tileIndex = 0; tileIndex < tileCount; tileIndex += 1) {
    const startOutput = tileIndex === 0
      ? 0
      : tileIndex * (tileHeight - overlap);
    const endOutput = Math.min(outputHeight, startOutput + tileHeight);
    const startOriginal = Math.round(startOutput / scale);
    const endOriginal = Math.min(
      image.naturalHeight,
      Math.round(endOutput / scale)
    );
    const tileOriginalHeight = Math.max(1, endOriginal - startOriginal);
    const tileOutputHeight = Math.max(
      1,
      Math.round(tileOriginalHeight * scale)
    );
    const canvas = document.createElement("canvas");
    canvas.width = outputWidth;
    canvas.height = tileOutputHeight;
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(
      image,
      0,
      startOriginal,
      image.naturalWidth,
      tileOriginalHeight,
      0,
      0,
      outputWidth,
      tileOutputHeight
    );

    const yOffset = startOriginal / image.naturalHeight;
    const yScale = tileOriginalHeight / image.naturalHeight;
    const keepFromOutput = tileIndex === 0
      ? 0
      : startOutput + overlap / 2;
    const keepToOutput = endOutput >= outputHeight
      ? outputHeight
      : endOutput - overlap / 2;

    tiles.push({
      index: tileIndex,
      dataUrl: canvas.toDataURL("image/png"),
      width: outputWidth,
      height: tileOutputHeight,
      yOffset,
      yScale,
      keepFrom: keepFromOutput / outputHeight,
      keepTo: keepToOutput / outputHeight
    });

    if (endOutput >= outputHeight) break;
  }

  return tiles;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function initRedactor({
  toast,
  isActive,
  onImageChange,
  onMaskCountChange
}) {
  const refs = {
    fileInput: document.querySelector("#redactorFileInput"),
    uploadButtons: [...document.querySelectorAll("[data-redactor-upload]")],
    empty: document.querySelector("#redactorEmpty"),
    viewport: document.querySelector("#redactorViewport"),
    artboard: document.querySelector("#redactorArtboard"),
    imageShell: document.querySelector("#redactorImageShell"),
    image: document.querySelector("#redactorImage"),
    overlay: document.querySelector("#redactorOverlay"),
    dimensions: document.querySelector("#redactorDimensions"),
    maskCount: document.querySelector("#redactorMaskCount"),
    ocrStatus: document.querySelector("#redactorOcrStatus"),
    ocrList: document.querySelector("#redactorOcrList"),
    undo: document.querySelector("#redactorUndoBtn"),
    clear: document.querySelector("#redactorClearBtn"),
    toolSwitch: document.querySelector("#redactorToolSwitch"),
    formatSwitch: document.querySelector("#redactorFormatSwitch"),
    zoomOut: document.querySelector("#redactorZoomOut"),
    zoomIn: document.querySelector("#redactorZoomIn"),
    zoomFit: document.querySelector("#redactorZoomFit"),
    zoomValue: document.querySelector("#redactorZoomValue")
  };

  const state = {
    image: null,
    sourceUrl: "",
    ocrTiles: [],
    fileName: "",
    originalWidth: 0,
    originalHeight: 0,
    masks: [],
    tokens: [],
    tool: "select",
    format: "png",
    scale: 1,
    autoFit: true,
    ocrStatus: "idle",
    ocrMessage: "等待图片",
    ocrRequest: 0,
    draft: null,
    drag: null,
    maskSequence: 0
  };

  function setOcrStatus(status, message) {
    const statusChanged = state.ocrStatus !== status;
    state.ocrStatus = status;
    state.ocrMessage = message;
    if (!refs.ocrStatus) return;
    refs.ocrStatus.dataset.state = status;
    refs.ocrStatus.querySelector("strong").textContent = message;
    if (statusChanged || status !== "loading") renderOcrList();
  }

  function updateCounts() {
    const count = state.masks.length;
    refs.maskCount.textContent = `${count} 处`;
    refs.undo.disabled = count === 0;
    refs.clear.disabled = count === 0;
    onMaskCountChange?.(count);
  }

  function updateImageVisibility() {
    const hasImage = Boolean(state.image);
    refs.empty.hidden = hasImage;
    refs.artboard.hidden = !hasImage;
    refs.undo.disabled = !hasImage || state.masks.length === 0;
    refs.clear.disabled = !hasImage || state.masks.length === 0;
  }

  function setScale(scale, autoFit = false) {
    state.scale = clamp(scale, 0.05, 3);
    state.autoFit = autoFit;
    if (!state.image) return;
    refs.imageShell.style.width = `${state.image.naturalWidth * state.scale}px`;
    refs.zoomValue.textContent = `${Math.round(state.scale * 100)}%`;
  }

  function fitToView() {
    if (!state.image) return;
    const available = Math.max(120, refs.viewport.clientWidth - 64);
    setScale(Math.min(1, available / state.image.naturalWidth), true);
  }

  function tokenBox(token) {
    return {
      x: clamp(Number(token.x) || 0, 0, 1),
      y: clamp(Number(token.y) || 0, 0, 1),
      width: clamp(Number(token.width) || 0, 0, 1),
      height: clamp(Number(token.height) || 0, 0, 1)
    };
  }

  function lineKeyOf(token) {
    return String(token.line ?? token.lineText ?? token.id);
  }

  function mergedLineBox(tokens) {
    const boxes = tokens.map(tokenBox);
    const left = Math.min(...boxes.map((box) => box.x));
    const top = Math.min(...boxes.map((box) => box.y));
    const right = Math.max(...boxes.map((box) => box.x + box.width));
    const bottom = Math.max(...boxes.map((box) => box.y + box.height));
    return {
      x: clamp(left, 0, 1),
      y: clamp(top, 0, 1),
      width: clamp(right - left, 0, 1),
      height: clamp(bottom - top, 0, 1)
    };
  }

  function renderOverlay() {
    if (!refs.overlay) return;
    const maskedKeys = new Set(
      state.masks.map((mask) => mask.sourceKey).filter(Boolean)
    );
    const tokenMarkup = state.tokens.map((token) => {
      const box = tokenBox(token);
      const masked =
        maskedKeys.has(`ocr:${token.id}`) ||
        maskedKeys.has(`line:${lineKeyOf(token)}`);
      return `
        <button
          class="ocr-hit${masked ? " is-masked" : ""}"
          type="button"
          data-token-id="${token.id}"
          title="${escapeHtml(token.lineText || token.text)}"
          aria-pressed="${masked}"
          style="left:${box.x * 100}%;top:${box.y * 100}%;width:${box.width * 100}%;height:${box.height * 100}%"
        ></button>
      `;
    }).join("");
    const maskMarkup = state.masks.map((mask) => `
      <span
        class="redact-mask"
        data-mask-id="${mask.id}"
        style="left:${mask.x * 100}%;top:${mask.y * 100}%;width:${mask.width * 100}%;height:${mask.height * 100}%"
      ></span>
    `).join("");
    refs.overlay.dataset.tool = state.tool;
    refs.overlay.innerHTML = `${tokenMarkup}${maskMarkup}<span class="redact-draft" id="redactorDraft"></span>`;
    updateDraftVisual();
  }

  function renderOcrList() {
    if (!refs.ocrList) return;
    if (state.ocrStatus === "loading") {
      refs.ocrList.innerHTML = '<div class="ocr-placeholder">正在把图片里的文字炸开…</div>';
      return;
    }
    if (state.ocrStatus === "error") {
      refs.ocrList.innerHTML = '<div class="ocr-placeholder error">未能识别文字，可以直接使用“框选”。</div>';
      return;
    }
    if (!state.tokens.length) {
      refs.ocrList.innerHTML = `<div class="ocr-placeholder">${escapeHtml(state.ocrMessage)}</div>`;
      return;
    }

    const groups = new Map();
    state.tokens.forEach((token) => {
      const key = lineKeyOf(token);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(token);
    });
    const maskedKeys = new Set(
      state.masks.map((mask) => mask.sourceKey).filter(Boolean)
    );
    refs.ocrList.innerHTML = [...groups.entries()].map(([key, tokens], index) => {
      const lineMasked = maskedKeys.has(`line:${key}`);
      const lineFullyMasked =
        lineMasked ||
        tokens.every((token) => maskedKeys.has(`ocr:${token.id}`));
      return `
        <div class="ocr-line">
          <span class="ocr-line-index">${String(index + 1).padStart(2, "0")}</span>
          <div class="ocr-token-list">
            <button
              class="ocr-line-toggle${lineFullyMasked ? " selected" : ""}"
              type="button"
              data-line-key="${escapeHtml(key)}"
              aria-pressed="${lineFullyMasked}"
            >整行</button>
            ${tokens.map((token) => {
              const masked = maskedKeys.has(`ocr:${token.id}`);
              return `<button
                class="ocr-token${masked ? " selected" : ""}"
                type="button"
                data-token-id="${token.id}"
                aria-pressed="${masked}"
              >${escapeHtml(token.text)}</button>`;
            }).join("")}
          </div>
        </div>
      `;
    }).join("");
  }

  function updateDraftVisual() {
    const draft = refs.overlay.querySelector("#redactorDraft");
    if (!draft) return;
    if (!state.draft) {
      draft.hidden = true;
      return;
    }
    draft.hidden = false;
    draft.style.left = `${state.draft.x * 100}%`;
    draft.style.top = `${state.draft.y * 100}%`;
    draft.style.width = `${state.draft.width * 100}%`;
    draft.style.height = `${state.draft.height * 100}%`;
  }

  function toggleToken(tokenId) {
    const token = state.tokens.find((item) => item.id === tokenId);
    if (!token) return;
    const lineSourceKey = `line:${lineKeyOf(token)}`;
    const lineMaskIndex = state.masks.findIndex(
      (mask) => mask.sourceKey === lineSourceKey
    );
    if (lineMaskIndex >= 0) {
      state.masks.splice(lineMaskIndex, 1);
    }
    const sourceKey = `ocr:${token.id}`;
    const existing = state.masks.findIndex((mask) => mask.sourceKey === sourceKey);
    if (existing >= 0) {
      state.masks.splice(existing, 1);
    } else {
      const box = tokenBox(token);
      state.masks.push({
        id: `mask-${++state.maskSequence}`,
        sourceKey,
        ...box
      });
    }
    renderOverlay();
    renderOcrList();
    updateCounts();
  }

  function toggleLine(key) {
    const lineKey = String(key);
    const tokens = state.tokens.filter(
      (token) => lineKeyOf(token) === lineKey
    );
    if (!tokens.length) return;
    const lineSourceKey = `line:${lineKey}`;
    const tokenSourceKeys = new Set(
      tokens.map((token) => `ocr:${token.id}`)
    );
    const lineMasked = state.masks.some(
      (mask) => mask.sourceKey === lineSourceKey
    );
    const allTokensMasked = tokens.every((token) =>
      state.masks.some((mask) => mask.sourceKey === `ocr:${token.id}`)
    );

    state.masks = state.masks.filter(
      (mask) =>
        mask.sourceKey !== lineSourceKey &&
        !tokenSourceKeys.has(mask.sourceKey)
    );
    if (!lineMasked && !allTokensMasked) {
      state.masks.push({
        id: `mask-${++state.maskSequence}`,
        sourceKey: lineSourceKey,
        ...mergedLineBox(tokens)
      });
    }

    renderOverlay();
    renderOcrList();
    updateCounts();
  }

  function clearMasks() {
    if (!state.masks.length) return;
    state.masks = [];
    state.draft = null;
    renderOverlay();
    renderOcrList();
    updateCounts();
  }

  function undoMask() {
    if (!state.masks.length) return;
    state.masks.pop();
    renderOverlay();
    renderOcrList();
    updateCounts();
  }

  function setTool(tool) {
    state.tool = tool === "draw" ? "draw" : "select";
    refs.toolSwitch.querySelectorAll("button").forEach((button) => {
      const active = button.dataset.redactTool === state.tool;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    renderOverlay();
  }

  function setFormat(format) {
    state.format = format === "jpg" ? "jpg" : "png";
    refs.formatSwitch.querySelectorAll("button").forEach((button) => {
      const active = button.dataset.redactFormat === state.format;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  function resetCanvas() {
    state.image = null;
    state.sourceUrl = "";
    state.ocrTiles = [];
    state.fileName = "";
    state.originalWidth = 0;
    state.originalHeight = 0;
    state.masks = [];
    state.tokens = [];
    state.draft = null;
    state.drag = null;
    state.ocrRequest += 1;
    refs.image.removeAttribute("src");
    refs.overlay.innerHTML = "";
    refs.dimensions.textContent = "未选择";
    refs.zoomValue.textContent = "100%";
    setOcrStatus("idle", "等待图片");
    updateImageVisibility();
    updateCounts();
    onImageChange?.(null);
  }

  function appendTileTokens(collected, tokens, tile) {
    for (const token of tokens) {
      const y = tile.yOffset + token.y * tile.yScale;
      const height = token.height * tile.yScale;
      const centerY = y + height / 2;
      if (centerY < tile.keepFrom || centerY > tile.keepTo) continue;
      collected.push({
        ...token,
        y,
        height,
        line: `${tile.index}:${token.line}`,
        lineText: token.lineText || token.text
      });
    }
  }

  async function recognizeWithServer(tiles, requestId) {
    const collected = [];
    for (let index = 0; index < tiles.length; index += 1) {
      setOcrStatus(
        "loading",
        tiles.length > 1
          ? `正在识别 ${index + 1} / ${tiles.length}`
          : "正在识别文字"
      );
      const tile = tiles[index];
      const response = await fetch("/api/ocr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: tile.dataUrl })
      });
      const contentType = response.headers.get("Content-Type") || "";
      if (!response.ok) {
        const data = contentType.includes("application/json")
          ? await response.json().catch(() => ({}))
          : {};
        throw new Error(data.error || "本地 OCR 服务不可用");
      }
      const result = await response.json();
      if (requestId !== state.ocrRequest) return null;
      appendTileTokens(collected, result.tokens || [], tile);
    }
    return collected;
  }

  function browserTokensFromResult(result, tile) {
    const tokens = [];
    let lineIndex = 0;
    for (const block of result?.data?.blocks || []) {
      for (const paragraph of block.paragraphs || []) {
        for (const line of paragraph.lines || []) {
          const lineText = String(line.text || "").trim();
          tokens.push(
            ...segmentLineTokens(
              lineText,
              line.bbox,
              `tesseract:${lineIndex}`,
              tile
            )
          );
          lineIndex += 1;
        }
      }
    }
    return tokens;
  }

  function paddleTokensFromResult(result, tile) {
    const tokens = [];
    (result?.items || []).forEach((item, lineIndex) => {
      const box = polygonBoundingBox(item.poly);
      if (!box) return;
      tokens.push(
        ...segmentLineTokens(
          item.text,
          box,
          `paddle:${lineIndex}`,
          tile
        )
      );
    });
    return tokens;
  }

  async function recognizeWithPaddle(tiles, requestId) {
    const collected = [];
    let activeTileIndex = 0;
    const cached = Boolean(paddleOcrPromise);
    const startedAt = Date.now();
    let loadingTimer = 0;
    setOcrStatus(
      "loading",
      cached
        ? "正在启动 PaddleOCR"
        : "首次加载 PaddleOCR 模型（完成后会缓存）"
    );
    loadingTimer = window.setInterval(() => {
      if (requestId !== state.ocrRequest) return;
      const seconds = Math.round((Date.now() - startedAt) / 1000);
      setOcrStatus(
        "loading",
        cached
          ? "正在启动 PaddleOCR"
          : seconds >= 5
            ? `首次加载 PaddleOCR · 已等待 ${seconds} 秒`
            : "正在下载 PaddleOCR 模型"
      );
    }, 1000);

    let ocr;
    try {
      const ocrPromise = getPaddleOcr();
      const tokenizerPromise = getJiebaTokenizer().catch(() => null);
      [ocr] = await Promise.all([ocrPromise, tokenizerPromise]);
    } finally {
      window.clearInterval(loadingTimer);
    }

    for (let index = 0; index < tiles.length; index += 1) {
      if (requestId !== state.ocrRequest) return null;
      activeTileIndex = index;
      const tile = tiles[index];
      setOcrStatus(
        "loading",
        tiles.length > 1
          ? `PaddleOCR 正在识别 ${index + 1} / ${tiles.length}`
          : "PaddleOCR 正在识别"
      );
      const blob = await (await fetch(tile.dataUrl)).blob();
      const [result] = await ocr.predict(blob, {
        onProgress(event) {
          if (requestId !== state.ocrRequest) return;
          if (event?.type === "det" && event.stage === "infer") {
            setOcrStatus(
              "loading",
              tiles.length > 1
                ? `PaddleOCR 定位文字 · ${activeTileIndex + 1}/${tiles.length}`
                : "PaddleOCR 正在定位文字"
            );
          }
        }
      });
      if (requestId !== state.ocrRequest) return null;
      appendTileTokens(
        collected,
        paddleTokensFromResult(result, tile),
        tile
      );
    }
    return collected;
  }

  async function recognizeWithTesseract(tiles, requestId) {
    const collected = [];
    let activeTileIndex = 0;
    browserOcrProgressHandler = (message) => {
      if (requestId !== state.ocrRequest) return;
      const status = browserOcrStatusText(message);
      setOcrStatus(
        "loading",
        tiles.length > 1
          ? `${status} · ${activeTileIndex + 1}/${tiles.length}`
          : status
      );
    };

    try {
      setOcrStatus("loading", "正在加载浏览器 OCR");
      await getJiebaTokenizer().catch(() => null);
      const worker = await getBrowserOcrWorker();
      for (let index = 0; index < tiles.length; index += 1) {
        if (requestId !== state.ocrRequest) return null;
        activeTileIndex = index;
        setOcrStatus(
          "loading",
          tiles.length > 1
            ? `浏览器 OCR ${index + 1} / ${tiles.length}`
            : "浏览器 OCR 正在识别"
        );
        const tile = tiles[index];
        const result = await worker.recognize(
          tile.dataUrl,
          {},
          { blocks: true, text: true }
        );
        if (requestId !== state.ocrRequest) return null;
        appendTileTokens(
          collected,
          browserTokensFromResult(result, tile),
          tile
        );
      }
      return collected;
    } finally {
      browserOcrProgressHandler = null;
    }
  }

  async function recognizeInBrowser(tiles, requestId) {
    try {
      return await recognizeWithPaddle(tiles, requestId);
    } catch {
      if (requestId !== state.ocrRequest) return null;
      setOcrStatus("loading", "PaddleOCR 不可用，正在切换备用 OCR");
      return await recognizeWithTesseract(tiles, requestId);
    }
  }

  async function runOcr() {
    if (!state.image) return;
    const requestId = ++state.ocrRequest;
    const tiles = state.ocrTiles;

    try {
      let collected;
      try {
        collected = await recognizeWithServer(tiles, requestId);
      } catch {
        if (requestId !== state.ocrRequest) return;
        setOcrStatus("loading", "正在切换浏览器 OCR");
        collected = await recognizeInBrowser(tiles, requestId);
      }
      if (requestId !== state.ocrRequest || collected === null) return;

      state.tokens = collected.map((token, index) => ({
        ...token,
        id: index
      }));
      setOcrStatus(
        state.tokens.length ? "ready" : "empty",
        state.tokens.length
          ? `已炸开 ${state.tokens.length} 个词块`
          : "未识别到文字，可手动框选"
      );
      renderOverlay();
    } catch {
      if (requestId !== state.ocrRequest) return;
      setOcrStatus("error", "OCR 不可用，可直接使用“框选”");
    }
  }

  async function loadFiles(files) {
    const file = [...files].find((item) => item.type.startsWith("image/"));
    if (!file) {
      toast("请选择图片文件", "error");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast("图片超过 30 MB", "error");
      return;
    }

    try {
      const dataUrl = await fileToDataUrl(file);
      const image = await loadImage(dataUrl);
      state.image = image;
      state.sourceUrl = dataUrl;
      state.fileName = file.name || "image";
      state.originalWidth = image.naturalWidth;
      state.originalHeight = image.naturalHeight;
      state.masks = [];
      state.tokens = [];
      state.draft = null;
      state.ocrRequest += 1;
      state.ocrTiles = createOcrTiles(image);

      refs.image.src = dataUrl;
      refs.overlay.innerHTML = "";
      refs.dimensions.textContent = `${image.naturalWidth} × ${image.naturalHeight}`;
      setOcrStatus("idle", "等待识别");
      updateImageVisibility();
      updateCounts();
      onImageChange?.({
        name: file.name || "图片",
        width: image.naturalWidth,
        height: image.naturalHeight
      });
      requestAnimationFrame(() => {
        fitToView();
        runOcr();
      });
    } catch (error) {
      toast(error.message || "图片读取失败", "error");
    }
  }

  function pointerPosition(event) {
    const rect = refs.overlay.getBoundingClientRect();
    return {
      x: clamp((event.clientX - rect.left) / Math.max(1, rect.width), 0, 1),
      y: clamp((event.clientY - rect.top) / Math.max(1, rect.height), 0, 1)
    };
  }

  function startDrawing(event) {
    if (state.tool !== "draw" || !state.image || event.button !== 0) return;
    if (event.target.closest(".ocr-hit")) return;
    const point = pointerPosition(event);
    state.drag = {
      pointerId: event.pointerId,
      startX: point.x,
      startY: point.y
    };
    state.draft = {
      x: point.x,
      y: point.y,
      width: 0,
      height: 0
    };
    refs.overlay.setPointerCapture(event.pointerId);
    updateDraftVisual();
    event.preventDefault();
  }

  function moveDrawing(event) {
    if (!state.drag || state.drag.pointerId !== event.pointerId) return;
    const point = pointerPosition(event);
    state.draft = {
      x: Math.min(state.drag.startX, point.x),
      y: Math.min(state.drag.startY, point.y),
      width: Math.abs(point.x - state.drag.startX),
      height: Math.abs(point.y - state.drag.startY)
    };
    updateDraftVisual();
  }

  function endDrawing(event) {
    if (!state.drag || state.drag.pointerId !== event.pointerId) return;
    const draft = state.draft;
    state.drag = null;
    state.draft = null;
    if (draft && draft.width >= 0.004 && draft.height >= 0.004) {
      state.masks.push({
        id: `mask-${++state.maskSequence}`,
        ...draft
      });
      renderOverlay();
      updateCounts();
    } else {
      updateDraftVisual();
    }
  }

  async function exportWithCanvas() {
    if (!state.image) throw new Error("请先上传图片");
    let scale = 1;
    if (state.format === "jpg") {
      const maxEdge = Math.max(state.originalWidth, state.originalHeight);
      if (maxEdge > 65_000) scale = 65_000 / maxEdge;
    }
    const width = Math.max(1, Math.round(state.originalWidth * scale));
    const height = Math.max(1, Math.round(state.originalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (state.format === "jpg") {
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(state.image, 0, 0, width, height);
    context.fillStyle = "#000000";
    state.masks.forEach((mask) => {
      context.fillRect(
        Math.floor(mask.x * width),
        Math.floor(mask.y * height),
        Math.ceil(mask.width * width),
        Math.ceil(mask.height * height)
      );
    });
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("图片导出失败"));
      }, state.format === "jpg" ? "image/jpeg" : "image/png", 0.94);
    });
  }

  async function exportImage() {
    if (!state.image) throw new Error("请先上传图片");
    let response;
    try {
      response = await fetch("/api/redact-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: state.sourceUrl,
          masks: state.masks,
          format: state.format,
          title: state.fileName.replace(/\.[^.]+$/, "") || "redacted"
        })
      });
    } catch {
      const blob = await exportWithCanvas();
      downloadBlob(blob, `${state.fileName.replace(/\.[^.]+$/, "") || "redacted"}-脱敏.${state.format}`);
      return { fallback: true, width: state.originalWidth, height: state.originalHeight };
    }

    if (response.ok) {
      const blob = await response.blob();
      const filename = `${state.fileName.replace(/\.[^.]+$/, "") || "redacted"}-脱敏.${state.format}`;
      downloadBlob(blob, filename);
      return {
        width: Number(response.headers.get("X-Image-Width")) || state.originalWidth,
        height: Number(response.headers.get("X-Image-Height")) || state.originalHeight
      };
    }

    const contentType = response.headers.get("Content-Type") || "";
    if (contentType.includes("application/json")) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || "图片导出失败");
    }

    const blob = await exportWithCanvas();
    downloadBlob(blob, `${state.fileName.replace(/\.[^.]+$/, "") || "redacted"}-脱敏.${state.format}`);
    return { fallback: true, width: state.originalWidth, height: state.originalHeight };
  }

  refs.uploadButtons.forEach((button) => {
    button.addEventListener("click", () => refs.fileInput.click());
  });
  refs.fileInput.addEventListener("change", async (event) => {
    await loadFiles(event.target.files || []);
    event.target.value = "";
  });
  refs.toolSwitch.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-redact-tool]");
    if (button) setTool(button.dataset.redactTool);
  });
  refs.formatSwitch.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-redact-format]");
    if (button) setFormat(button.dataset.redactFormat);
  });
  refs.ocrList.addEventListener("click", (event) => {
    const lineButton = event.target.closest("button[data-line-key]");
    if (lineButton) {
      toggleLine(lineButton.dataset.lineKey);
      return;
    }
    const button = event.target.closest("button[data-token-id]");
    if (button) toggleToken(Number(button.dataset.tokenId));
  });
  refs.overlay.addEventListener("click", (event) => {
    const button = event.target.closest(".ocr-hit");
    if (button && state.tool === "select") {
      toggleToken(Number(button.dataset.tokenId));
    }
  });
  refs.overlay.addEventListener("pointerdown", startDrawing);
  refs.overlay.addEventListener("pointermove", moveDrawing);
  refs.overlay.addEventListener("pointerup", endDrawing);
  refs.overlay.addEventListener("pointercancel", endDrawing);
  refs.undo.addEventListener("click", undoMask);
  refs.clear.addEventListener("click", clearMasks);
  refs.zoomOut.addEventListener("click", () => setScale(state.scale / 1.25));
  refs.zoomIn.addEventListener("click", () => setScale(state.scale * 1.25));
  refs.zoomFit.addEventListener("click", fitToView);

  window.addEventListener("paste", async (event) => {
    if (!isActive?.()) return;
    const files = [...(event.clipboardData?.files || [])].filter((file) =>
      file.type.startsWith("image/")
    );
    if (!files.length) return;
    event.preventDefault();
    await loadFiles(files);
  });

  window.addEventListener("resize", () => {
    if (state.image && state.autoFit) fitToView();
  });

  window.addEventListener("keydown", (event) => {
    if (!isActive?.() || !state.image) return;
    const target = event.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement
    ) {
      return;
    }
    if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      undoMask();
    } else if (event.key === "Escape") {
      state.drag = null;
      state.draft = null;
      updateDraftVisual();
    }
  });

  setTool("select");
  setFormat("png");
  setOcrStatus("idle", "等待图片");
  updateImageVisibility();
  updateCounts();

  return {
    loadFiles,
    clearMasks,
    undoMask,
    exportImage,
    reset: resetCanvas,
    hasImage: () => Boolean(state.image)
  };
}
