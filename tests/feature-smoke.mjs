import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import sharp from "sharp";
import { segmentLineTokens } from "../src/redactor.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const chromePath =
  process.env.LONGSHOT_CHROMIUM_PATH ||
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

let apiProcess;
let webProcess;
let browser;
let baseUrl;

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitForUrl(url, timeout = 15_000) {
  const started = Date.now();
  let lastError;
  while (Date.now() - started < timeout) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError?.message}`);
}

function spawnProcess(script, args, env) {
  return spawn(script, args, {
    cwd: rootDir,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"]
  });
}

async function stopProcess(child) {
  if (!child || child.exitCode !== null) return;
  child.kill("SIGTERM");
  await Promise.race([
    new Promise((resolve) => child.once("exit", resolve)),
    new Promise((resolve) => setTimeout(resolve, 3_000))
  ]);
  if (child.exitCode === null) child.kill("SIGKILL");
}

before(async () => {
  const apiPort = await getFreePort();
  const webPort = await getFreePort();
  const env = {
    LONGSHOT_API_PORT: String(apiPort),
    LONGSHOT_WEB_PORT: String(webPort),
    ...(existsSync(chromePath) ? { LONGSHOT_CHROMIUM_PATH: chromePath } : {})
  };

  apiProcess = spawnProcess(process.execPath, ["server/index.js"], env);
  webProcess = spawnProcess(
    process.execPath,
    [path.join(rootDir, "node_modules/vite/bin/vite.js"), "--host", "127.0.0.1"],
    env
  );

  await waitForUrl(`http://127.0.0.1:${apiPort}/api/health`);
  baseUrl = `http://127.0.0.1:${webPort}/`;
  await waitForUrl(baseUrl);
  browser = await chromium.launch({
    headless: true,
    ...(existsSync(chromePath) ? { executablePath: chromePath } : {})
  });
});

after(async () => {
  await browser?.close();
  await Promise.all([stopProcess(webProcess), stopProcess(apiProcess)]);
});

test("imports a full GPT HTML file and applies the selected style mode", async () => {
  const fixture = `<!doctype html>
  <html>
    <head>
      <title>会被忽略的标题</title>
      <style>body { color: red; }</style>
      <script>window.parent.__unsafe = true</script>
    </head>
    <body>
      <article class="gpt-answer">
        <h1>GPT HTML 导入测试</h1>
        <p style="color: rgb(233, 94, 63); font-weight: 700; padding-left: 18px; position: fixed; background-image: url(https://example.com/tracker.png)">
          一段<strong>加粗</strong>回答
        </p>
        <table><thead><tr><th>项目</th><th>结果</th></tr></thead>
        <tbody><tr><td>尺寸</td><td>与 Markdown 一致</td></tr></tbody></table>
        <pre><code>const ok = true;</code></pre>
        <a href="javascript:alert(1)" onclick="alert(2)">危险链接</a>
        <img src="data:image/png;base64,iVBORw0KGgo=" onerror="alert(3)" alt="">
        <iframe src="https://example.com"></iframe>
        <form><input value="unsafe"><button>提交</button></form>
      </article>
    </body>
  </html>`;

  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.locator("#fileInput").setInputFiles({
    name: "gpt-answer.html",
    mimeType: "text/html",
    buffer: Buffer.from(fixture)
  });

  const preview = page.locator("#previewContent");
  await page.waitForFunction(() =>
    document.querySelector("#documentTitle")?.textContent === "GPT HTML 导入测试"
  );
  assert.equal(
    await page.locator("#contentModeSwitch button.active").getAttribute("data-content-mode"),
    "html"
  );
  assert.equal(await preview.locator("h1").textContent(), "GPT HTML 导入测试");
  assert.equal(await preview.locator("table tr").count(), 2);
  assert.equal(await preview.locator("pre code").textContent(), "const ok = true;");
  assert.equal(await preview.locator("script, style, iframe, form, input, button").count(), 0);
  const sanitizedMarkup = await preview.innerHTML();
  assert.ok(!sanitizedMarkup.includes("javascript:"));
  assert.ok(!sanitizedMarkup.includes("onclick"));
  assert.ok(!sanitizedMarkup.includes("onerror"));

  await page.locator('#htmlStyleSwitch [data-html-style="preserve"]').click();
  const paragraphStyleHandle = await page.waitForFunction(
    () => {
      const paragraph = document.querySelector("#previewContent p");
      if (!paragraph || getComputedStyle(paragraph).color !== "rgb(233, 94, 63)") {
        return false;
      }
      const style = getComputedStyle(paragraph);
      return {
        color: style.color,
        fontWeight: style.fontWeight,
        paddingLeft: style.paddingLeft,
        position: style.position,
        backgroundImage: style.backgroundImage
      };
    },
    { timeout: 5_000 }
  );
  const paragraphStyle = await paragraphStyleHandle.jsonValue();
  assert.equal(paragraphStyle.color, "rgb(233, 94, 63)");
  assert.equal(paragraphStyle.fontWeight, "700");
  assert.equal(paragraphStyle.paddingLeft, "18px");
  assert.equal(paragraphStyle.position, "static");
  assert.equal(paragraphStyle.backgroundImage, "none");
  assert.equal(await page.evaluate(() => window.__unsafe), undefined);
  await context.close();
});

test("maps ChatGPT data components to the original card layout", async () => {
  const image = await sharp(
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="500"><rect width="100%" height="100%" fill="#5b93de"/></svg>'
    )
  ).png().toBuffer();
  const imageSrc = `data:image/png;base64,${image.toString("base64")}`;
  const fixture = `
    <div data-markdown-text-style="assistant-message">
      <div data-d-response="" data-d-direction="col">
        <h2 data-d-component="title" data-d-size="lg">一、系列规划：建议 5 集</h2>
        <div data-d-component="box" data-d-direction="col" data-d-has-border
          style="border: 1px solid var(--color-border); border-radius: var(--dil-radius-lg); padding-block: calc(var(--spacing, 0.25rem) * 3); padding-inline: calc(var(--spacing, 0.25rem) * 3); gap: calc(var(--spacing, 0.25rem) * 3);">
          <div data-d-component="row" data-d-direction="row" data-d-align="center" data-d-justify="between">
            <p data-d-component="text"><strong>系列名称</strong></p>
            <div data-d-component="badge" data-color="success" data-size="sm" data-pill="" data-variant="soft">推荐方案</div>
          </div>
          <h1 data-d-component="title" data-d-size="2xl"><strong>一路向南</strong></h1>
          <p data-d-component="text" data-d-size="sm" style="color: var(--color-text-secondary);">滇川旅行影像记录 · 2026.12—2027.01</p>
          <div data-d-component="divider" style="--divider-color: var(--color-border-subtle); --divider-size: 1px;"></div>
          <div data-d-component="row" data-d-direction="row" data-d-align="start" style="gap: calc(var(--spacing, 0.25rem) * 3);">
            <div data-d-component="box" data-d-direction="col" data-d-image-frame=""
              style="border-radius: var(--dil-radius-xl); aspect-ratio: 4 / 5; background-color: var(--color-surface-tertiary); flex: 0 0 auto; max-width: 104px; width: 100%;">
              <div data-d-component="image" style="border-radius: var(--dil-radius-xl); aspect-ratio: 4 / 5; height: 100%; width: 100%; overflow: hidden;">
                <img src="${imageSrc}" alt="缩略图" style="border-radius: var(--dil-radius-xl); aspect-ratio: 4 / 5; height: 100%; width: 100%; object-fit: cover; object-position: 50% 50%;">
                <div data-d-image-loading=""><div>Loading</div></div>
                <div class="TDEhyb5K"><button type="button">分享</button></div>
              </div>
            </div>
            <div data-d-component="box" data-d-direction="col" style="flex: 1 1 0%; gap: calc(var(--spacing, 0.25rem) * 1);">
              <p data-d-component="text"><strong>EP01｜从春城开始</strong></p>
              <p data-d-component="text">昆明：抵达、翠湖海鸥、讲武堂、篆新市场。</p>
              <p data-d-component="text" data-d-size="xs" style="color: var(--color-text-secondary);">建议成片：8–12 分钟</p>
            </div>
          </div>
        </div>
        <blockquote data-d-component="blockquote">
          <p data-d-component="text">一段引用内容。</p>
        </blockquote>
        <ol data-d-component="list" data-d-marker="number" data-d-marker-layout="native">
          <li data-d-component="list-item">
            <div><div data-d-component="label"><p data-d-component="text">第一项内容</p></div></div>
          </li>
          <li data-d-component="list-item">
            <div><div data-d-component="label"><p data-d-component="text">第二项内容</p></div></div>
          </li>
        </ol>
        <div data-d-component="table">
          <div data-d-table-viewport="true">
            <table data-d-dividers="" style="table-layout: auto;">
              <tbody>
                <tr data-d-component="table-row">
                  <th data-d-component="table-cell" data-d-valign="start"><p data-d-component="text">列一</p></th>
                  <th data-d-component="table-cell" data-d-valign="start"><p data-d-component="text">列二</p></th>
                </tr>
                <tr data-d-component="table-row">
                  <td data-d-component="table-cell" data-d-valign="start"><p data-d-component="text">内容一</p></td>
                  <td data-d-component="table-cell" data-d-valign="start"><p data-d-component="text">内容二</p></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>`;

  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.locator('#contentModeSwitch [data-content-mode="html"]').click();
  await page.locator("#editor").fill(fixture);
  await page.locator("#previewContent .chatgpt-html").waitFor({ timeout: 5_000 });
  await page.waitForFunction(() => {
    const image = document.querySelector("#previewContent .chatgpt-html img");
    return image?.complete && image.naturalWidth > 0;
  });

  const styles = await page.evaluate(() => {
    const card = document.querySelector('#previewContent [data-d-component="box"][data-d-has-border]');
    const badge = document.querySelector('#previewContent [data-d-component="badge"]');
    const frame = document.querySelector('#previewContent [data-d-image-frame]');
    const title = document.querySelector('#previewContent [data-d-component="title"][data-d-size="2xl"]');
    const row = document.querySelector('#previewContent [data-d-component="row"][data-d-align="start"]');
    const listItem = document.querySelector('#previewContent [data-d-component="list-item"]');
    const quote = document.querySelector('#previewContent [data-d-component="blockquote"]');
    const table = document.querySelector('#previewContent [data-d-component="table"]');
    const headerCell = document.querySelector('#previewContent th[data-d-component="table-cell"]');
    const bodyCell = document.querySelector('#previewContent td[data-d-component="table-cell"]');
    const cardStyle = getComputedStyle(card);
    const badgeStyle = getComputedStyle(badge);
    const frameRect = frame.getBoundingClientRect();
    return {
      borderColor: cardStyle.borderColor,
      borderRadius: cardStyle.borderRadius,
      padding: cardStyle.padding,
      gap: cardStyle.gap,
      badgeColor: badgeStyle.color,
      badgeBackground: badgeStyle.backgroundColor,
      badgeRadius: badgeStyle.borderRadius,
      frameWidth: Math.round(frameRect.width),
      frameHeight: Math.round(frameRect.height),
      titleSize: getComputedStyle(title).fontSize,
      rowDisplay: getComputedStyle(row).display,
      listDisplay: getComputedStyle(listItem).display,
      listMarkerColor: getComputedStyle(listItem, "::marker").color,
      quoteColor: getComputedStyle(quote).color,
      quoteBorderLeft: getComputedStyle(quote).borderLeft,
      tableBorderWidth: getComputedStyle(table).borderTopWidth,
      tableRadius: getComputedStyle(table).borderRadius,
      headerBackground: getComputedStyle(headerCell).backgroundColor,
      bodyCellBackground: getComputedStyle(bodyCell).backgroundColor,
      cellRightBorderWidth: getComputedStyle(bodyCell).borderRightWidth,
      headerCellBottomBorder: getComputedStyle(headerCell).borderBottom,
      loadingNodes: document.querySelectorAll("#previewContent [data-d-image-loading], #previewContent .TDEhyb5K").length
    };
  });

  assert.deepEqual(styles, {
    borderColor: "rgb(38, 38, 38)",
    borderRadius: "12px",
    padding: "12px",
    gap: "12px",
    badgeColor: "rgb(5, 184, 76)",
    badgeBackground: "rgb(1, 26, 12)",
    badgeRadius: "999px",
    frameWidth: 104,
    frameHeight: 130,
    titleSize: "26px",
    rowDisplay: "flex",
    listDisplay: "list-item",
    listMarkerColor: "rgb(180, 180, 180)",
    quoteColor: "rgb(180, 180, 180)",
    quoteBorderLeft: "2px solid rgb(90, 90, 90)",
    tableBorderWidth: "0px",
    tableRadius: "0px",
    headerBackground: "rgba(0, 0, 0, 0)",
    bodyCellBackground: "rgba(0, 0, 0, 0)",
    cellRightBorderWidth: "0px",
    headerCellBottomBorder: "1px solid rgb(38, 38, 38)",
    loadingNodes: 0
  });
  await context.close();
});

test("maps ChatGPT grids, checkboxes, and custom timeline markers", async () => {
  const fixture = `
    <div data-markdown-text-style="assistant-message">
      <div data-d-response="" data-d-direction="col">
        <div data-d-component="box" data-d-direction="col" data-d-has-border
          style="border: 1px solid var(--color-border); border-radius: var(--dil-radius-lg); padding-block: calc(var(--spacing, 0.25rem) * 3); padding-inline: calc(var(--spacing, 0.25rem) * 3); gap: calc(var(--spacing, 0.25rem) * 3);">
          <div data-d-component="box" data-d-direction="col" style="gap: calc(var(--spacing, 0.25rem) * 1);">
            <div data-d-component="badge" data-color="success" data-size="sm" data-pill="" data-variant="soft">推荐方案</div>
            <h1 data-d-component="title" data-d-size="2xl"><strong>滇川 · 冬日旅拍纪录</strong></h1>
          </div>
          <div data-d-component="grid" style="gap: calc(var(--spacing, 0.25rem) * 3); grid-template-columns: repeat(2, minmax(0px, 1fr));">
            <div data-d-component="grid-item" data-d-direction="col" style="--grid-item-column: auto; --grid-item-row: auto;">
              <h1 data-d-component="title" data-d-size="2xl" data-d-tabular-nums="true"><strong>4</strong></h1>
              <p data-d-component="text"><strong>正片集数</strong></p>
              <p data-d-component="text" data-d-size="xs" style="color: var(--color-text-secondary);">每集约 12—20 分钟</p>
            </div>
            <div data-d-component="grid-item" data-d-direction="col" style="--grid-item-column: auto; --grid-item-row: auto;">
              <h1 data-d-component="title" data-d-size="2xl" data-d-tabular-nums="true"><strong>1</strong></h1>
              <p data-d-component="text"><strong>预告片</strong></p>
              <p data-d-component="text" data-d-size="xs" style="color: var(--color-text-secondary);">约 60—90 秒</p>
            </div>
          </div>
        </div>
        <ol data-d-component="list" data-d-connector="solid" data-d-marker="number" data-d-marker-layout="custom"
          style="--d-list-row-gap: calc(var(--spacing, 0.25rem) * 3); gap: calc(var(--spacing, 0.25rem) * 3);">
          <li data-d-component="list-item" data-d-connector="solid" data-d-marker="number" data-d-marker-layout="custom">
            <span aria-hidden="true" data-d-marker="number"></span>
            <div><div data-d-component="label"><p data-d-component="text">第一阶段</p></div></div>
          </li>
          <li data-d-component="list-item" data-d-connector="solid" data-d-marker="number" data-d-marker-layout="custom">
            <span aria-hidden="true" data-d-marker="number"></span>
            <div><div data-d-component="label"><p data-d-component="text">第二阶段</p></div></div>
          </li>
        </ol>
        <ul data-d-component="list" data-d-marker="none" data-d-marker-layout="custom" style="gap: 0px;">
          <li data-d-component="list-item" data-d-marker-layout="custom">
            <div data-has-label="" data-orientation="left" class="check-row">
              <button type="button" role="checkbox" aria-checked="false" data-state="unchecked" data-d-component="checkbox"></button>
              <label><span data-d-component="label">行李箱、相机、镜头。</span></label>
            </div>
          </li>
        </ul>
        <button type="button" data-color="secondary" data-variant="outline" data-pill="" data-size="lg" data-block="" data-d-component="button">重置拍摄清单</button>
      </div>
    </div>`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.locator('#contentModeSwitch [data-content-mode="html"]').click();
  await page.locator("#editor").fill(fixture);
  await page.locator("#previewContent .chatgpt-html").waitFor({ timeout: 5_000 });

  const result = await page.evaluate(() => {
    const card = document.querySelector('#previewContent [data-d-component="box"][data-d-has-border]');
    const badge = document.querySelector('#previewContent [data-d-component="badge"]');
    const grid = document.querySelector('#previewContent [data-d-component="grid"]');
    const items = [...grid.children];
    const checkbox = document.querySelector('#previewContent [data-d-component="checkbox"]');
    const label = document.querySelector("#previewContent label");
    const customMarker = document.querySelector('#previewContent span[data-d-marker]');
    const staticButton = document.querySelector('#previewContent [data-d-component="button"]');
    const itemRects = items.map((item) => {
      const rect = item.getBoundingClientRect();
      return { x: Math.round(rect.x), y: Math.round(rect.y) };
    });
    const gridStyle = getComputedStyle(grid);
    const markerStyle = getComputedStyle(customMarker);
    return {
      badgeWidth: Math.round(badge.getBoundingClientRect().width),
      cardWidth: Math.round(card.getBoundingClientRect().width),
      gridDisplay: gridStyle.display,
      gridColumns: gridStyle.gridTemplateColumns.split(" ").length,
      sameGridRow: itemRects[0].y === itemRects[1].y && itemRects[0].x < itemRects[1].x,
      checkboxTag: checkbox.tagName,
      checkboxState: checkbox.getAttribute("data-state"),
      checkboxSize: [
        Math.round(checkbox.getBoundingClientRect().width),
        Math.round(checkbox.getBoundingClientRect().height)
      ],
      labelDisplay: getComputedStyle(label).display,
      labelText: label.textContent.trim(),
      markerDisplay: markerStyle.display,
      markerSize: [
        Math.round(customMarker.getBoundingClientRect().width),
        Math.round(customMarker.getBoundingClientRect().height)
      ],
      staticButtonTag: staticButton.tagName,
      staticButtonText: staticButton.textContent.trim(),
      staticButtonDisplay: getComputedStyle(staticButton).display
    };
  });

  assert.ok(result.badgeWidth < 100);
  assert.ok(result.badgeWidth < result.cardWidth / 2);
  assert.equal(result.gridDisplay, "grid");
  assert.equal(result.gridColumns, 2);
  assert.equal(result.sameGridRow, true);
  assert.equal(result.checkboxTag, "SPAN");
  assert.equal(result.checkboxState, "unchecked");
  assert.deepEqual(result.checkboxSize, [18, 18]);
  assert.equal(result.labelDisplay, "block");
  assert.equal(result.labelText, "行李箱、相机、镜头。");
  assert.equal(result.markerDisplay, "grid");
  assert.deepEqual(result.markerSize, [24, 24]);
  assert.equal(result.staticButtonTag, "SPAN");
  assert.equal(result.staticButtonText, "重置拍摄清单");
  assert.equal(result.staticButtonDisplay, "flex");

  const exportResponse = await fetch(new URL("/api/export", baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contentType: "html",
      html: fixture,
      htmlStyleMode: "preserve",
      title: "chatgpt-grid-test",
      theme: "dark",
      fontSize: 16,
      lineHeight: 1.75,
      paragraphGap: 22,
      mode: "device",
      format: "png",
      renderWidth: 440
    })
  });
  assert.equal(exportResponse.status, 200);
  const exported = await sharp(Buffer.from(await exportResponse.arrayBuffer())).metadata();
  assert.equal(exported.width, 1200);
  await context.close();
});

test("adds breathing room between ChatGPT image groups and following text", async () => {
  const image = await sharp(
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="100%" height="100%" fill="#4c84d1"/></svg>'
    )
  ).png().toBuffer();
  const imageSrc = `data:image/png;base64,${image.toString("base64")}`;
  const imageGroup = (component) => `
    <div data-d-component="${component}" data-d-direction="${component === "row" ? "row" : "col"}"
      style="max-width: 768px; min-width: 0px; width: 100%;">
      <div data-d-component="box" data-d-direction="col" style="max-width: 100%; min-width: 0px; width: 768px;">
        <div>
          <div data-d-component="grid" style="gap: 8px; grid-template-columns: repeat(3, minmax(0px, 1fr));">
            <div data-d-component="grid-item" data-d-direction="col" style="--grid-item-column: span 3; --grid-item-row: auto;">
              <div data-d-component="row" data-d-direction="row" style="aspect-ratio: 363 / 200; width: 100%;">
                <div data-d-component="box" data-d-direction="col" data-d-clip="true"
                  style="border-radius: 12px; height: 100%; width: 100%; overflow: hidden;">
                  <div data-d-component="image" style="border-radius: 12px; height: 100%; width: 100%; overflow: hidden;">
                    <img src="${imageSrc}" alt="图片组" style="height: 100%; width: 100%; object-fit: cover;">
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>`;
  const fixture = `
    <div data-markdown-text-style="assistant-message">
      <div data-dil-response="" data-d-direction="col">
        ${imageGroup("row")}
        <p data-d-component="text"><strong>主题：一场旅行的开始</strong></p>
        <p data-d-component="text">建议时长：12—15 分钟。</p>
        ${imageGroup("box")}
        <p data-d-component="text">盒子图片组后的说明。</p>
        ${imageGroup("box")}
        <h2 data-d-component="title" data-d-size="lg">图片后的标题</h2>
      </div>
    </div>`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.locator('#contentModeSwitch [data-content-mode="html"]').click();
  await page.locator("#editor").fill(fixture);
  await page.locator("#previewContent .chatgpt-html").waitFor({ timeout: 5_000 });
  await page.waitForFunction(() => {
    const image = document.querySelector("#previewContent .chatgpt-html img");
    return image?.complete && image.naturalWidth > 0;
  });

  const metrics = await page.evaluate(() => {
    const response = document.querySelector("#previewContent [data-dil-response]");
    const groups = [...response.children].filter((element) =>
      element.querySelector('[data-d-component="image"]')
    );
    return {
      responseGap: getComputedStyle(response).gap,
      groups: groups.map((group) => {
        const next = group.nextElementSibling;
        const groupRect = group.getBoundingClientRect();
        const nextRect = next.getBoundingClientRect();
        return {
          component: group.getAttribute("data-d-component"),
          nextComponent: next.getAttribute("data-d-component"),
          marginBottom: getComputedStyle(group).marginBottom,
          gapPixels: Math.round(nextRect.top - groupRect.bottom),
          imageHeight: Math.round(
            group.querySelector("img").getBoundingClientRect().height
          )
        };
      })
    };
  });

  assert.equal(metrics.responseGap, "16px");
  assert.deepEqual(
    metrics.groups.map(({ imageHeight, ...group }) => group),
    [
      {
        component: "row",
        nextComponent: "text",
        marginBottom: "12px",
        gapPixels: 28
      },
      {
        component: "box",
        nextComponent: "text",
        marginBottom: "12px",
        gapPixels: 28
      },
      {
        component: "box",
        nextComponent: "title",
        marginBottom: "4px",
        gapPixels: 28
      }
    ]
  );
  assert.ok(metrics.groups.every((group) => group.imageHeight > 100));
  await context.close();
});

test("removes empty ChatGPT paragraphs and applies auto row spacing", async () => {
  const fixture = `
    <div data-markdown-text-style="assistant-message">
      <div data-dil-response="" data-d-direction="col">
        <p data-d-component="text"></p>
        <div data-d-component="row" data-d-direction="row" data-d-auto-spacing="" data-d-justify="between">
          <p data-d-component="text"><strong>系列名称</strong></p>
          <div data-d-component="badge" data-color="success" data-pill="" data-variant="soft">推荐方案</div>
        </div>
        <p data-d-component="text">下一段正文。</p>
      </div>
    </div>`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.locator('#contentModeSwitch [data-content-mode="html"]').click();
  await page.locator("#editor").fill(fixture);
  await page.locator("#previewContent .chatgpt-html").waitFor({ timeout: 5_000 });

  const result = await page.evaluate(() => {
    const response = document.querySelector("#previewContent [data-dil-response]");
    const row = response.querySelector('[data-d-component="row"]');
    return {
      emptyParagraphs: response.querySelectorAll("p:empty").length,
      rowDisplay: getComputedStyle(row).display,
      rowGap: getComputedStyle(row).gap,
      rowJustify: getComputedStyle(row).justifyContent,
      firstChild: response.firstElementChild?.getAttribute("data-d-component")
    };
  });

  assert.deepEqual(result, {
    emptyParagraphs: 0,
    rowDisplay: "flex",
    rowGap: "8px",
    rowJustify: "space-between",
    firstChild: "row"
  });
  await context.close();
});

test("auto-detects pasted ChatGPT HTML and enables original-style mode", async () => {
  const fixture = `
    <div data-markdown-text-style="assistant-message">
      <div data-d-response="" data-d-direction="col">
        <h2 data-d-component="title" data-d-size="lg">自动识别测试</h2>
        <p data-d-component="text">粘贴后应自动进入原样式适配。</p>
      </div>
    </div>`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.locator("#editor").evaluate((editor, source) => {
    const clipboard = new DataTransfer();
    clipboard.setData("text/plain", source);
    editor.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: clipboard
      })
    );
  }, fixture);
  await page.waitForFunction(() =>
    document.querySelector("#sourceModeLabel")?.textContent === "CHATGPT HTML"
  );
  assert.equal(
    await page.locator("#contentModeSwitch button.active").getAttribute("data-content-mode"),
    "html"
  );
  assert.equal(
    await page.locator("#htmlStyleSwitch button.active").getAttribute("data-html-style"),
    "preserve"
  );
  assert.equal(
    await page.locator("#toast").textContent(),
    "已识别 ChatGPT HTML，并启用原样式适配"
  );
  await context.close();
});

test("migrates legacy saved ChatGPT HTML to original-style mode", async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem(
      "longshot-workspace-v1",
      JSON.stringify({
        markdown: "",
        html: `<div data-markdown-text-style="assistant-message"><div data-d-response="" data-d-direction="col"><h2 data-d-component="title" data-d-size="lg">旧状态迁移</h2></div></div>`,
        contentMode: "html",
        htmlStyleMode: "theme",
        workspace: "writer",
        theme: "dark",
        mode: "device",
        format: "png",
        fontSize: 16,
        lineHeight: 1.75,
        paragraphGap: 22
      })
    );
  });
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.locator("#previewContent .chatgpt-html").waitFor({ timeout: 5_000 });
  assert.equal(
    await page.locator("#htmlStyleSwitch button.active").getAttribute("data-html-style"),
    "preserve"
  );
  assert.equal(await page.locator("#sourceModeLabel").textContent(), "CHATGPT HTML");
  await context.close();
});

test("preserves ChatGPT code blocks, Shiki colors, and KaTeX MathML", async () => {
  const fixture = `
    <div data-markdown-text-style="assistant-message">
      <div data-d-response="" data-d-direction="col">
        <div data-d-component="code-block">
          <div><span>python</span><button type="button">复制代码</button></div>
          <pre><div><code class="language-python"><span class="line"><span style="--shiki-light:#cf222e;--shiki-dark:#ff7b72">const</span> value = 1;</span></code></div></pre>
        </div>
        <p data-d-component="text">行内代码：<code>const x = 1</code></p>
        <div class="katex-display">
          <span class="katex">
            <span class="katex-mathml"><math xmlns="http://www.w3.org/1998/Math/MathML" display="block"><semantics><mrow><mi>x</mi><mo>=</mo><mfrac><mn>1</mn><mn>2</mn></mfrac></mrow><annotation encoding="application/x-tex">x=\\frac{1}{2}</annotation></semantics></math></span>
            <span class="katex-html" aria-hidden="true"><span>duplicate formula</span></span>
          </span>
        </div>
      </div>
    </div>`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.locator('#contentModeSwitch [data-content-mode="html"]').click();
  await page.locator("#editor").fill(fixture);
  await page.locator("#previewContent .chatgpt-html").waitFor({ timeout: 5_000 });

  const result = await page.evaluate(() => {
    const codeBlock = document.querySelector('#previewContent [data-d-component="code-block"]');
    const pre = codeBlock.querySelector("pre");
    const preCode = pre.querySelector("code");
    const inlineCode = document.querySelector('#previewContent p code');
    const shiki = codeBlock.querySelector('span[style*="--shiki-dark"]');
    const math = document.querySelector("#previewContent math");
    const mathRect = math.getBoundingClientRect();
    return {
      codeBlockRadius: getComputedStyle(codeBlock).borderRadius,
      codeBlockOverflow: getComputedStyle(codeBlock).overflow,
      preWhiteSpace: getComputedStyle(pre).whiteSpace,
      preOverflowX: getComputedStyle(pre).overflowX,
      preBackground: getComputedStyle(pre).backgroundColor,
      preCodeBackground: getComputedStyle(preCode).backgroundColor,
      preCodeBorderWidth: getComputedStyle(preCode).borderTopWidth,
      inlineCodeBackground: getComputedStyle(inlineCode).backgroundColor,
      inlineCodeRadius: getComputedStyle(inlineCode).borderRadius,
      shikiColor: getComputedStyle(shiki).color,
      katexVisualNodes: document.querySelectorAll("#previewContent .katex-html").length,
      mathTags: document.querySelectorAll("#previewContent math").length,
      mathVisible: mathRect.width > 0 && mathRect.height > 0
    };
  });

  assert.deepEqual(result, {
    codeBlockRadius: "12px",
    codeBlockOverflow: "hidden",
    preWhiteSpace: "pre",
    preOverflowX: "auto",
    preBackground: "rgb(13, 17, 23)",
    preCodeBackground: "rgba(0, 0, 0, 0)",
    preCodeBorderWidth: "0px",
    inlineCodeBackground: "rgb(20, 20, 20)",
    inlineCodeRadius: "5px",
    shikiColor: "rgb(255, 123, 114)",
    katexVisualNodes: 0,
    mathTags: 1,
    mathVisible: true
  });

  const exportResponse = await fetch(new URL("/api/export", baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contentType: "html",
      html: fixture,
      htmlStyleMode: "preserve",
      title: "code-math-test",
      theme: "dark",
      fontSize: 16,
      lineHeight: 1.75,
      paragraphGap: 22,
      mode: "device",
      format: "png",
      renderWidth: 440
    })
  });
  assert.equal(exportResponse.status, 200);
  const metadata = await sharp(Buffer.from(await exportResponse.arrayBuffer())).metadata();
  assert.equal(metadata.width, 1200);
  assert.ok((metadata.height || 0) > 1000);
  await context.close();
});

test("exports GPT HTML with the same phone-mode output width as Markdown", async () => {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    acceptDownloads: true
  });
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.locator('#contentModeSwitch [data-content-mode="html"]').click();
  await page.locator("#editor").fill(`
    <h1>GPT HTML 长图</h1>
    <p><strong>加粗</strong>内容</p>
    <ul><li>第一项</li><li>第二项</li></ul>
    <table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>
  `);
  const downloadPromise = page.waitForEvent("download", { timeout: 30_000 });
  await page.locator("#exportBtn").click();
  const download = await downloadPromise;
  const metadata = await sharp(await download.path()).metadata();
  assert.equal(metadata.width, 1200);
  assert.ok((metadata.height || 0) > 1000);
  assert.equal(download.suggestedFilename(), "GPT HTML 长图.png");
  await context.close();
});

test(
  "tiles long screenshot OCR and toggles whole-line redaction",
  { skip: process.platform !== "darwin" },
  async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="4000">
      <rect width="100%" height="100%" fill="#fff"/>
      <text x="60" y="130" font-size="64" font-family="sans-serif" fill="#111">TOP ORDER A680</text>
      <text x="60" y="2010" font-size="64" font-family="sans-serif" fill="#111">MIDDLE NAME ALICE</text>
      <text x="60" y="3910" font-size="64" font-family="sans-serif" fill="#111">BOTTOM SECRET 2291</text>
    </svg>`;
    const image = await sharp(Buffer.from(svg)).png().toBuffer();
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.locator('#workspaceSwitch [data-workspace="redactor"]').click();
    await page.locator("#redactorFileInput").setInputFiles({
      name: "long-sensitive.png",
      mimeType: "image/png",
      buffer: image
    });
    await page.locator('#redactorOcrStatus[data-state="ready"]').waitFor({
      timeout: 30_000
    });
    const tokenText = await page.locator(".ocr-token").allTextContents();
    assert.ok(tokenText.join(" ").includes("TOP"));
    assert.ok(tokenText.join(" ").includes("BOTTOM"));

    const lineButton = page.locator(".ocr-line-toggle").first();
    await lineButton.click();
    assert.equal(await page.locator(".redact-mask").count(), 1);
    await lineButton.click();
    assert.equal(await page.locator(".redact-mask").count(), 0);
    await page.locator(".ocr-token").first().click();
    assert.equal(await page.locator(".redact-mask").count(), 1);
    await context.close();
  }
);

test("segments OCR lines into non-overlapping Chinese word boxes", () => {
  const tokens = segmentLineTokens(
    "订单号：A680-2291",
    { x0: 65, y0: 61, x1: 741, y1: 147 },
    "paddle:0",
    { width: 1200, height: 520 }
  );

  assert.equal(tokens.map((token) => token.text).join(""), "订单号：A680-2291");
  assert.ok(tokens.length >= 3);
  for (let index = 1; index < tokens.length; index += 1) {
    const previous = tokens[index - 1];
    const current = tokens[index];
    assert.ok(
      previous.x + previous.width <= current.x + 0.000001,
      `tokens overlap: ${previous.text} and ${current.text}`
    );
  }
});
