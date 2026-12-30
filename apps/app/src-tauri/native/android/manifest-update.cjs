#!/usr/bin/env node
// 发版时把 Android APK 写入 updater manifest（latest.json）的 android 字段。
// 客户端自检只读这份静态清单，不请求 GitHub API。需在 tauri-updater-manifest
// 工作流（重新生成 latest.json）之后运行。环境变量：TAG、VERSION、NOTES、GH_TOKEN。
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`缺少环境变量 ${name}`);
  return value;
}

function gh(args) {
  return execFileSync("gh", args, { encoding: "utf8" }).trim();
}

// 手机与 TV 共用一个 Release，包名不同，不能互相覆盖安装。
function pickApkAsset(assets, version) {
  const expected = `GameEmulator_${version}_android.apk`;
  const apk = assets.find(asset => asset.name === expected && asset.state === "uploaded" && asset.size > 0);
  if (!apk) throw new Error(`未找到已上传的手机版安装包 ${expected}`);
  return apk.name;
}

module.exports = { pickApkAsset };

if (require.main === module) {
  const repo = process.env.GITHUB_REPOSITORY || "while-coder/GameEmulator";
  const tag = requiredEnv("TAG");
  const version = requiredEnv("VERSION");
  const notes = process.env.NOTES || "";
  const release = JSON.parse(gh(["api", `repos/${repo}/releases/tags/${tag}`]));
  const apkName = pickApkAsset(release.assets, version);
  const url = `https://github.com/${repo}/releases/download/${tag}/${apkName}`;

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "game-emulator-manifest-"));
  try {
    gh(["release", "download", "updater", "--repo", repo, "--pattern", "latest.json", "--dir", workDir]);
    const manifestPath = path.join(workDir, "latest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    manifest.android = { version, notes, url };
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    gh(["release", "upload", "updater", manifestPath, "--repo", repo, "--clobber"]);
    console.log(`已写入 android 更新项：${version} -> ${url}`);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}
