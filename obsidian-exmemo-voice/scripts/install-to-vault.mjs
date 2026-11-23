import { access, copyFile, mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const vaultRoot = resolve(process.env.OBSIDIAN_VAULT || "/exports/mine/Nexus");
const pluginId = "exmemo-voice";
const destination = join(vaultRoot, ".obsidian", "plugins", pluginId);
const files = ["main.js", "manifest.json", "styles.css"];

await access(vaultRoot);
await mkdir(destination, { recursive: true });

for (const file of files) {
  const source = join(projectRoot, file);
  const target = join(destination, file);
  await access(source);
  await copyFile(source, target);
  console.log(`已安装 ${file} -> ${target}`);
}

console.log(`插件已安装到：${destination}`);
