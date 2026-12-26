import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const source = path.join(
  rootDir,
  "node_modules/jieba-wasm/pkg/web/jieba_rs_wasm_bg.wasm"
);
const destination = path.join(rootDir, "public/jieba_rs_wasm_bg.wasm");

await mkdir(path.dirname(destination), { recursive: true });
await copyFile(source, destination);
console.log("Copied jieba WASM to public/");
