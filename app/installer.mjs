// Build the Windows installer: one setup file that installs the app with the MCP server
// (app/mcp) beside it, where the "Connect an AI assistant" screen looks for it.
//
//   npm run installer        (in app/)
//
// Two files come out. target/app/bundle/nsis/SnowMapPy_<version>_x64-setup.exe is Tauri's own
// installer, with Windows' classic pages. target/app/bundle/SnowMapPy_<version>_setup.exe is the
// one to hand out: the setup window in the app's look (app/setup), with the first one inside,
// which it runs without its pages.
//
// PROJ (for region files in other coordinate systems) goes next to them, in proj/: fetched once
// into target/proj by the engine's fetch_proj.py, from the pinned pyproj wheel. So do
// LICENSE.txt and THIRD-PARTY-NOTICES.txt, the licences of everything inside (notices.mjs).
// Both programs are built with the shipping profile ([profile.app] in the root Cargo.toml).
// The server is built first and handed to Tauri's bundler, which wants it under
// src-tauri/binaries/ with the system's target in its name (that folder is not in git).
// Check the result with checks/installer_check.py.
import { execSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

process.chdir(import.meta.dirname);
const run = (command) => execSync(command, { stdio: "inherit" });
const target = execSync("rustc --print host-tuple").toString().trim();

// without the Google sign-in client the app it installs cannot download anything (snowmappy-ee auth.rs)
for (const name of ["SNOWMAPPY_OAUTH_CLIENT_ID", "SNOWMAPPY_OAUTH_CLIENT_SECRET"])
  if (!process.env[name]) throw new Error(`set ${name} before building the setup file (CONTRIBUTING.md)`);

if (!existsSync("../target/proj/LICENSE_proj")) {
  // the engine is where cargo keeps it
  const { packages } = JSON.parse(execSync("cargo metadata --format-version 1", { maxBuffer: 1 << 28 }));
  const engine = dirname(packages.find((p) => p.name === "snowmappy-ee").manifest_path);
  run(`python "${join(engine, "fetch_proj.py")}" ../target/proj`);
}
run("node notices.mjs");
run("cargo build --profile app -p snowmappy-assistant");
mkdirSync("src-tauri/binaries", { recursive: true });
copyFileSync("../target/app/snowmappy-mcp.exe", `src-tauri/binaries/snowmappy-mcp-${target}.exe`);
run("npx tauri build --bundles nsis --config src-tauri/tauri.installer.conf.json -- --profile app");

// the setup window, with that installer inside
// (Tauri names its installer after the app's version; older ones may lie beside it)
const version = /^version = "(.+)"/m.exec(readFileSync("../Cargo.toml", "utf8"))[1];
const nsis = `SnowMapPy_${version}_x64-setup.exe`;
run("npx vite build --mode setup");
execSync("cargo build --profile app -p snowmappy-setup", {
  stdio: "inherit",
  env: { ...process.env, SNOWMAPPY_PAYLOAD: resolve(`../target/app/bundle/nsis/${nsis}`), SNOWMAPPY_VERSION: version },
});
copyFileSync("../target/app/snowmappy-setup.exe", `../target/app/bundle/SnowMapPy_${version}_setup.exe`);
console.log(`target/app/bundle/SnowMapPy_${version}_setup.exe`);
