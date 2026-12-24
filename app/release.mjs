// Put the files of a release together, after `npm run installer` and the signature of the update
// (release.yml), in app/:
//
//   node release.mjs v0.2.0        (the tag; GITHUB_REPOSITORY is owner/name, set by GitHub Actions)
//
// target/release-files/ then holds SnowMapPy-setup.exe, for people, always under that name;
// SnowMapPy-<version>-update.exe and its .sig, which the app downloads to update itself; and
// latest.json, which tells it so. notes.md is the text of the release, from CHANGELOG.md.
import { createHash, createPublicKey, verify } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

process.chdir(import.meta.dirname);
const read = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const tag = process.argv[2];
const repository = process.env.GITHUB_REPOSITORY;
if (!repository) throw new Error("set GITHUB_REPOSITORY to owner/name");

const version = /^version = "(.+)"/m.exec(read("../Cargo.toml"))[1];
const shown = JSON.parse(read("package.json")).version;
if (tag !== `v${version}` || shown !== version) throw new Error(`the tag is ${tag}, Cargo.toml says ${version} and package.json ${shown}: they must agree`);

const section = read("../CHANGELOG.md").split(/^## /m).find((part) => part.startsWith(`[${version}]`));
const notes = section?.slice(section.indexOf("\n")).trim();
if (!notes) throw new Error(`CHANGELOG.md has nothing under "## [${version}]"`);

const out = "../target/release-files";
const installer = `../target/app/bundle/nsis/SnowMapPy_${version}_x64-setup.exe`;
const update = `SnowMapPy-${version}-update.exe`;

// every installed copy would refuse an update signed with another key than the one it holds
const raw = (text) => Buffer.from(Buffer.from(text, "base64").toString().split("\n")[1], "base64").subarray(10);
const { pubkey } = JSON.parse(read("src-tauri/tauri.conf.json")).plugins.updater;
const key = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw(pubkey)]), format: "der", type: "spki" });
if (!verify(null, createHash("blake2b512").update(readFileSync(installer)).digest(), key, raw(read(`${installer}.sig`)))) throw new Error("the update is not signed with the key in tauri.conf.json: every installed copy would refuse it");

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
copyFileSync(`../target/app/bundle/SnowMapPy_${version}_setup.exe`, `${out}/SnowMapPy-setup.exe`);
copyFileSync(installer, `${out}/${update}`);
copyFileSync(`${installer}.sig`, `${out}/${update}.sig`);
writeFileSync(`${out}/notes.md`, `${notes}\n`);
const latest = {
  version,
  notes: notes.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"), // the app opens no address that comes from the web
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": { signature: read(`${installer}.sig`).trim(), url: `https://github.com/${repository}/releases/download/${tag}/${update}` },
  },
};
writeFileSync(`${out}/latest.json`, `${JSON.stringify(latest, null, 2)}\n`);
console.log(`${out}: SnowMapPy-setup.exe, ${update}, ${update}.sig, latest.json, notes.md`);
