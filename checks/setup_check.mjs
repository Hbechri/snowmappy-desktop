// Open the setup window as built and look at its first page, installing nothing:
//
//   node checks/setup_check.mjs [--setup target/app/bundle/SnowMapPy_0.9.0_setup.exe]
//
// It starts the setup file with WebView2's debugging port open, then checks that the page is
// drawn in the bundled font with the version it installs, that Install waits for the terms to
// be accepted, that the terms open, and that the window logs no error. It never presses
// Install. Screenshots go to checks/results/setup-*.png. Exit 0 only if every step passes.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises"; // rmSync gives up at once on a file still held
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const checks = import.meta.dirname;
const at = process.argv.indexOf("--setup");
const built = join(checks, "../target/app/bundle");
const file = at > 0 ? process.argv[at + 1] : join(built, readdirSync(built).find((f) => f.endsWith("_setup.exe")));
const port = 9334;
const tmp = mkdtempSync(join(tmpdir(), "snowsetup-")); // the window's browser profile
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const step = (name, ok, note = "") => (results.push(ok), console.log(`${name}: ${ok ? "PASS" : "FAIL"}${note ? ` (${note})` : ""}`));

const setup = spawn(resolve(file), [], {
  env: { ...process.env, WEBVIEW2_USER_DATA_FOLDER: join(tmp, "webview"), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` },
  stdio: "ignore",
});
let socket, next = 0;
const waiting = new Map();
const errors = [];
const send = (method, params = {}) => new Promise((done) => (waiting.set(++next, done), socket.send(JSON.stringify({ id: next, method, params }))));
const page = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
const until = async (expression, seconds) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(200)) {
    const value = await page(expression);
    if (value) return value;
  }
  return null;
};
const shot = async (name) => {
  await sleep(800);
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  mkdirSync(join(checks, "results"), { recursive: true });
  writeFileSync(join(checks, "results", `setup-${name}.png`), Buffer.from(data, "base64"));
};

try {
  let target;
  for (const end = Date.now() + 30_000; Date.now() < end && !target; await sleep(300)) {
    target = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json(), () => []).then((pages) => pages.find((p) => p.type === "page"));
  }
  if (!target) throw new Error("the window did not open (no page on the debugging port)");
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((open, fail) => ((socket.onopen = open), (socket.onerror = fail)));
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.text);
    if (message.method === "Log.entryAdded" && message.params.entry.level === "error") errors.push(`${message.params.entry.text} ${message.params.entry.url ?? ""}`.trim());
    waiting.get(message.id)?.(message.result ?? {});
  };
  await send("Runtime.enable");
  await send("Log.enable");
  // the debugging port names the page before it is there: a reload then would cancel its loading for good
  await until(`location.host === "tauri.localhost" && document.readyState === "complete"`, 15);
  await send("Page.reload"); // so that errors of the first load are seen too

  const title = await until(`/^(Install|Update) SnowMapPy( again)?$/.test(document.querySelector("h1")?.textContent) && document.fonts.ready.then(() => document.fonts.check('16px "Reddit Sans"')) && document.querySelector("h1").textContent`, 15);
  const version = await until(`/^Version \\d+\\.\\d+\\.\\d+$/.test(document.querySelector(".install-side small")?.textContent) && document.querySelector(".install-side small").textContent`, 10);
  const folder = await page(`document.querySelector(".folder output")?.textContent ?? ""`);
  await shot("first");
  step("first page", !!title && !!version && /SnowMapPy$/.test(folder), title ? `${title}, ${version}, bundled font, a folder named SnowMapPy` : "no heading, or not in the bundled font");

  const waits = await page(`[...document.querySelectorAll("button")].find((b) => /^(Install|Update)$/.test(b.textContent.trim()))?.disabled`);
  await page(`document.querySelector("#accept").click()`);
  const free = await page(`![...document.querySelectorAll("button")].find((b) => /^(Install|Update)$/.test(b.textContent.trim())).disabled`);
  await page(`document.querySelector("#accept").click()`);
  step("Install waits for the terms", waits === true && free === true, "disabled until the box is ticked; not pressed");

  await page(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "terms of use").click()`);
  const terms = await until(`document.querySelector("dialog.legal[open] h2")?.textContent === "Terms of use" && document.querySelectorAll("dialog.legal[open] h3").length`, 5);
  await shot("terms");
  step("the terms open", !!terms, `${terms} sections`);
  step("no error in the window's console", errors.length === 0, errors.join("; "));
} catch (e) {
  step("setup window", false, e.message);
} finally {
  socket?.close();
  spawnSync("taskkill", ["/pid", String(setup.pid), "/t", "/f"]); // with its browser processes: they hold the profile
  await sleep(500);
  try { await rm(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 }); } catch { console.log(`left behind: ${tmp}`); }
}
process.exit(results.every(Boolean) ? 0 : 1);
