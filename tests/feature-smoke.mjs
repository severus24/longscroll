import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import sharp from "sharp";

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
  assert.equal(await preview.locator("script, style").count(), 0);

  await page.locator('#htmlStyleSwitch [data-html-style="preserve"]').click();
  await page.locator('#previewContent p[style*="color"]').waitFor({ timeout: 5_000 });
  const paragraphStyle = await preview.locator("p").first().evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      color: style.color,
      fontWeight: style.fontWeight,
      paddingLeft: style.paddingLeft,
      position: style.position,
      backgroundImage: style.backgroundImage
    };
  });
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
    loadingNodes: 0
  });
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
