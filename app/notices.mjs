// Write THIRD-PARTY-NOTICES.txt: the licences of the open-source software inside the installed
// app, each followed by the packages it covers. Run by installer.mjs; the file lands in
// target/notices/ and is installed beside SnowMapPy (Settings > About > Open-source software).
//
//   node notices.mjs        (in app/)
//
// It covers what ships: the Rust crates the app and the MCP server are built from (normal
// dependencies only, for Windows), the npm packages bundled into the window, and PROJ with the
// libraries that came with it (target/proj, from the pyproj wheel).
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

process.chdir(import.meta.dirname);
const LICENCE_FILE = /^(licen[cs]e|copying|notice|copyright|RedditSans-OFL)/i;
const texts = new Map(); // licence text, without spacing differences -> [text, packages]
const bare = []; // packages that ship no licence file, with the licence they declare
const add = (pkg, dir, declared) => {
  const files = existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).filter((f) => f.isFile() && LICENCE_FILE.test(f.name) && !/\.(rs|toml|json|js|html)$/i.test(f.name)).map((f) => f.name)
    : [];
  if (!files.length) return bare.push(`${pkg} (${declared || "licence not stated"})`);
  for (const f of files.sort()) {
    const text = readFileSync(join(dir, f), "utf8").replace(/\r\n/g, "\n").trim();
    const key = text.replace(/\s+/g, " ");
    if (!texts.has(key)) texts.set(key, [text, new Set()]);
    texts.get(key)[1].add(pkg);
  }
};

// Rust: walk the normal dependencies of the two programs that ship
const meta = JSON.parse(execSync("cargo metadata --format-version 1 --filter-platform x86_64-pc-windows-msvc", { maxBuffer: 1 << 28 }));
const packages = new Map(meta.packages.map((p) => [p.id, p]));
const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
const seen = new Set();
let crates = 0;
const todo = meta.packages.filter((p) => p.name === "snowmappy-app" || p.name === "snowmappy-assistant").map((p) => p.id);
while (todo.length) {
  const id = todo.pop();
  if (seen.has(id)) continue;
  seen.add(id);
  for (const dep of nodes.get(id).deps) if (dep.dep_kinds.some((k) => k.kind === null)) todo.push(dep.pkg);
}
for (const id of seen) {
  const p = packages.get(id);
  // the engine's own crates are SnowMapPy, under the licence of LICENSE.txt
  if (p.source && !p.name.startsWith("snowmappy-")) crates++, add(`${p.name} ${p.version}`, dirname(p.manifest_path), p.license);
}

// npm: what app/package.json depends on, and what those depend on
const npmSeen = new Set();
const walk = (name, from) => {
  // as Node finds a package: in node_modules of this folder, then of each folder above
  for (let dir = from; ; dir = dirname(dir)) {
    const at = join(dir, "node_modules", name);
    if (basename(dir) !== "node_modules" && existsSync(join(at, "package.json"))) {
      if (npmSeen.has(at)) return;
      npmSeen.add(at);
      const pkg = JSON.parse(readFileSync(join(at, "package.json"), "utf8"));
      add(`${pkg.name} ${pkg.version} (npm)`, at, typeof pkg.license === "string" ? pkg.license : pkg.license?.type);
      for (const dep of Object.keys(pkg.dependencies ?? {})) walk(dep, at);
      return;
    }
    if (dirname(dir) === dir) return;
  }
};
for (const dep of Object.keys(JSON.parse(readFileSync("package.json", "utf8")).dependencies)) walk(dep, resolve("."));

// PROJ, from the pyproj wheel (fetch_proj.py keeps its licence beside it)
add("PROJ 9.5.1", "../target/proj", "MIT");
add("Reddit Sans (the type)", "src/brand");

const rule = "=".repeat(78);
const out = [
  "SnowMapPy includes the open-source software below. Each licence is followed by the packages it",
  "covers. SnowMapPy itself is under the MIT licence, in LICENSE.txt beside this file.",
  "",
  "PROJ came with these libraries, each under its own licence, whose full text is at the address given:",
  "  libcurl (curl licence) https://curl.se/docs/copyright.html",
  "  libtiff (libtiff licence) https://libtiff.gitlab.io/libtiff/project/license.html",
  "  libjpeg-turbo (IJG, BSD-3-Clause and zlib licences) https://github.com/libjpeg-turbo/libjpeg-turbo/blob/main/LICENSE.md",
  "    This software is based in part on the work of the Independent JPEG Group.",
  "  zlib (zlib licence) https://zlib.net/zlib_license.html",
  "  liblzma (0BSD) https://github.com/tukaani-project/xz/blob/master/COPYING",
  "  SQLite (public domain) https://sqlite.org/copyright.html",
  "  Microsoft Visual C++ runtime (msvcp140), redistributed under the Visual Studio licence terms",
  "PROJ's data includes the EPSG Geodetic Parameter Dataset, used under the EPSG terms of use",
  "(https://epsg.org/terms-of-use.html).",
  "The Sign in with Google button is Google's own image, used under its branding guidelines",
  "(https://developers.google.com/identity/branding-guidelines): it is not under SnowMapPy's licence.",
  "",
  ...[...texts.values()].flatMap(([text, pkgs]) => [rule, [...pkgs].sort().join(", "), rule, "", text, ""]),
  rule,
  "These packages ship no licence file; the licence they declare is in brackets:",
  rule,
  "",
  ...bare.sort(),
  "",
];
mkdirSync("../target/notices", { recursive: true });
writeFileSync("../target/notices/THIRD-PARTY-NOTICES.txt", out.join("\r\n"));
console.log(`THIRD-PARTY-NOTICES.txt: ${crates} crates, ${npmSeen.size} npm packages, ${texts.size} licence texts, ${bare.length} without a file`);
