// The app version appears in package.json, its lock file, Cargo.toml and Cargo.lock.
//   node scripts/version.mjs 0.2.0            set all of them
//   node scripts/version.mjs --check v0.2.0   fail unless all of them (and the tag) agree
import { readFileSync, writeFileSync } from "node:fs";

const files = {
  "package.json": [/("version": ")([^"]+)(")/],
  "package-lock.json": [
    /^(\{\s*"name": "railhead",\s*"version": ")([^"]+)(")/,
    /("": \{\s*"name": "railhead",\s*"version": ")([^"]+)(")/,
  ],
  "src-tauri/Cargo.toml": [/^(version = ")([^"]+)(")/m],
  "src-tauri/Cargo.lock": [/(name = "railhead"\r?\nversion = ")([^"]+)(")/],
};

const [first, tag] = process.argv.slice(2);
const checking = first === "--check";
const requested = checking ? tag?.replace(/^v/, "") : first;
if (!checking && !/^\d+\.\d+\.\d+$/.test(requested ?? "")) {
  console.error("Usage: node scripts/version.mjs <x.y.z> | --check [tag]");
  process.exit(1);
}

const found = new Set(requested ? [requested] : []);
for (const [file, patterns] of Object.entries(files)) {
  const path = new URL(`../${file}`, import.meta.url);
  let text = readFileSync(path, "utf8");
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (!match) throw new Error(`No version found in ${file}`);
    if (checking) found.add(match[2]);
    else text = text.replace(pattern, `$1${requested}$3`);
  }
  if (!checking) writeFileSync(path, text);
}

if (checking && found.size !== 1) {
  console.error(`Versions disagree: ${[...found].join(", ")}`);
  process.exit(1);
}
console.log(checking ? `Version ${[...found][0]} is consistent` : `Set version ${requested}`);
