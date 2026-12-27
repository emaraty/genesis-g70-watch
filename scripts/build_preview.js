#!/usr/bin/env node
/**
 * Builds an official Zepp OS PREVIEW-mode .zpk package using @zeppos/zpm
 * (BuildMode = "preview") so Zepp App Developer Mode accepts it via zpkd1:// QR code.
 */
const path = require("path");
const fs = require("fs");
const { execSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const npmRoot = execSync("npm root -g").toString().trim();
const zpmPath = path.join(npmRoot, "@zeppos", "zeus-cli", "node_modules", "@zeppos", "zpm");
const zpm = require(zpmPath);

async function main() {
  const distDir = path.join(root, "dist");
  fs.mkdirSync(distDir, { recursive: true });
  for (const f of fs.readdirSync(distDir)) {
    fs.rmSync(path.join(distDir, f), { recursive: true, force: true });
  }

  const zabName = await zpm.start({
    path: root,
    targets: ["active-max"],
    buildMode: "preview",
    jsc: "bin",
    png2vg: true,
    resize: true,
    prune: true,
    compress: true,
    ip: false,
    "build-in-tmp": true,
    legacyZpkName: false,
  });

  if (!zabName) {
    throw new Error("zpm.start returned empty zabName");
  }
  console.log("Built preview ZAB:", zabName);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
