// The website's pictures of the app: the real window of the real program showing a real result,
// captured through WebView2's debugging port (as checks/app_check.mjs drives it). Nothing is drawn
// or generated here: every picture is what the program put on screen.
//
//   node website/tools/app_shots.mjs --app <snowmappy-app.exe> --job <a finished run's folder> --result <its result.zarr>
//                                    [--name winter_2023_2024] [--also <another finished run's folder>=<name>]...
//                                    [--setup <SnowMapPy_..._setup.exe>] [--out website/src/app] [--only <picture>]
//
// Windows, Node 22 or later, ffmpeg on the path (WebP pictures and the video).
// Writes the pictures the pages show: the Home, New run, account and assistant windows, single cards cut
// out of the result's window and New run's, a recording of the days being played (play.mp4, with play.webp as its
// still), the first page of the setup window (with --setup; Install is never pressed), and shots.json with every
// picture's size.
//
// The run and its result are copied to a temporary folder under the name given, so the pictures
// do not carry a private folder name; its days, time and memory are the run's own. The runs given
// with --also only fill the list of runs: their records are copied under their new names and they
// are never opened. What belongs to this computer or its user is kept out, and nothing else is
// touched: the window's question about the Earth Engine account is answered here, with a made-up one
// (the real one is never asked for), and so is the setup window's about an installed version; the
// "About this run" details stay closed (they hold paths), the assistant screen's paths
// are drawn as stand-ins (C:\Users\you\...), and a card cut out of the window loses the window's
// scrollbar. A picture whose text still holds one of this computer's folders is not taken.
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises"; // rmSync gives up at once on a file still held
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const arg = (flag, fallback) => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : fallback);
const need = (flag) => arg(flag) ?? (console.error(`missing ${flag}`), process.exit(2));
const [APP, JOB, STORE] = ["--app", "--job", "--result"].map((flag) => resolve(need(flag)));
const NAME = arg("--name", "winter_2023_2024");
const OUT = resolve(arg("--out", join(here, "..", "src", "app")));
const SETUP = arg("--setup");
const ONLY = arg("--only"); // one picture's name, while trying things out
const ALSO = process.argv.flatMap((flag, i, all) => (flag === "--also" ? [all[i + 1].split("=")] : [])); // [folder, name] of each other run
let port = 9343; // each program opened has the next one, and a browser profile of its own: the last one may still be closing
const [WIDE, HIGH] = [1280, 820]; // the window, in CSS pixels
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ffmpeg = (...args) => {
  const ran = spawnSync("ffmpeg", ["-v", "error", "-y", ...args], { encoding: "utf8" });
  if (ran.status !== 0) throw new Error(`ffmpeg: ${ran.error?.message ?? ran.stderr}`);
};

// the run and its result, under a neutral name
const tmp = mkdtempSync(join(tmpdir(), "snowshots-"));
const store = join(tmp, "results", `${NAME}.zarr`);
cpSync(STORE, store, { recursive: true });
const job = join(tmp, "jobs", basename(JOB));
mkdirSync(job, { recursive: true });
const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const request = { ...json(join(JOB, "job.json")), name: NAME, out_dir: dirname(store) };
writeFileSync(join(job, "job.json"), JSON.stringify(request));
writeFileSync(join(job, "status.json"), JSON.stringify({ ...json(join(JOB, "status.json")), output: store }));
// the other runs: their records only, beside the first one's region and results
for (const [folder, name] of ALSO) {
  const other = join(tmp, "jobs", basename(resolve(folder)));
  mkdirSync(other, { recursive: true });
  writeFileSync(join(other, "job.json"), JSON.stringify({ ...json(join(folder, "job.json")), name, out_dir: dirname(store), shapefile: request.shapefile }));
  writeFileSync(join(other, "status.json"), JSON.stringify({ ...json(join(folder, "status.json")), output: join(dirname(store), `${name}.zarr`) }));
}
// what no picture may show: this computer's folders, as written and as JSON writes them
const PRIVATE = [homedir(), tmp, dirname(APP), request.shapefile && dirname(request.shapefile)].filter(Boolean).flatMap((path) => [path, JSON.stringify(path).slice(1, -1)]).map((path) => path.toLowerCase());
mkdirSync(OUT, { recursive: true });
const sizesFile = join(OUT, "shots.json");
const sizes = existsSync(sizesFile) ? JSON.parse(readFileSync(sizesFile, "utf8")) : {};

// the answers given here in place of this computer's: a ready account, then nobody's, and a first install
const READY = { configured: true, signed_in: true, own_client: false, email: "you@example.org", project: "my-snow-project" };
const NOBODY = { configured: true, signed_in: false, own_client: false };
const answers = { ee_account: READY };

let program, socket, nextId = 0, onFrame = null;
const waiting = new Map();
const send = (method, params = {}) =>
  new Promise((done, fail) => {
    waiting.set(++nextId, { done, fail });
    socket.send(JSON.stringify({ id: nextId, method, params }));
  });
/** Starts a program with its window's debugging port open, and talks to the page in it. */
const open = async (file) => {
  port += 1;
  program = spawn(file, [], {
    cwd: dirname(file),
    env: { ...process.env, SNOWMAPPY_JOBS: join(tmp, "jobs"), WEBVIEW2_USER_DATA_FOLDER: join(tmp, `webview-${port}`), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` },
    stdio: "ignore",
  });
  let target;
  for (const end = Date.now() + 30_000; Date.now() < end && !target; await sleep(300)) {
    target = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json(), () => []).then((pages) => pages.find((p) => p.type === "page" && /tauri/.test(p.url)));
  }
  if (!target) throw new Error("the window did not open (no page on the debugging port)");
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ready, fail) => ((socket.onopen = ready), (socket.onerror = fail)));
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === "Page.screencastFrame") return onFrame?.(message.params);
    if (message.method === "Fetch.requestPaused") {
      const { requestId, request } = message.params;
      const answer = answers[new URL(request.url).pathname.slice(1)];
      if (request.method !== "POST" || !answer) return void send("Fetch.continueRequest", { requestId });
      const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "Tauri-Response", "Tauri-Response": "ok", "Content-Type": "application/json" };
      return void send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: Object.entries(headers).map(([name, value]) => ({ name, value })), body: Buffer.from(JSON.stringify(answer)).toString("base64") });
    }
    const call = waiting.get(message.id);
    if (call) (waiting.delete(message.id), message.error ? call.fail(new Error(message.error.message)) : call.done(message.result));
  };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Fetch.enable", { patterns: ["ee_account", "about"].map((command) => ({ urlPattern: `http://ipc.localhost/${command}*` })) });
  // the debugging port names the page before it is there: a reload then would cancel its loading for good
  for (const end = Date.now() + 15_000; Date.now() < end && !(await page(`location.host === "tauri.localhost" && document.readyState === "complete"`).catch(() => false)); ) await sleep(100);
};
/** Ends the program and the browser processes it started. */
const close = async () => {
  socket?.close();
  if (program) spawnSync("taskkill", ["/pid", String(program.pid), "/t", "/f"]);
  await sleep(500);
};
const page = async (expression) => {
  const answer = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
  return answer.result.value;
};
const until = async (expression, seconds = 30) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(200)) {
    const value = await page(expression);
    if (value) return value;
  }
  throw new Error(`never true: ${expression}`);
};
const click = (label) => until(`(() => { const b = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(label)}); if (b) b.click(); return !!b; })()`, 10);
const see = (pick, block = "start") => page(`(${pick}).scrollIntoView({ block: ${JSON.stringify(block)} })`);
const q = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
const cardOf = (selector) => `${q(selector)}.closest(".card")`;
const made = [];
/** The window as it stands, or one part of it (`pick`, an expression for the element, with a little of the ground around it). */
const shot = async (name, pick) => {
  if (ONLY && ONLY !== name) return;
  await page(`document.documentElement.classList.toggle("cut", ${!!pick})`);
  if (pick) await see(pick, "center");
  await sleep(1800); // numbers, charts and map tiles finish moving
  const text = (await page("document.body.innerText")).toLowerCase();
  if (PRIVATE.some((path) => text.includes(path))) throw new Error(`${name} would show a folder of this computer: not taken`);
  const clip = pick
    ? await page(`(() => { const r = (${pick}).getBoundingClientRect(); return { x: r.x - 12, y: r.y - 12, width: r.width + 24, height: r.height + 24, scale: 1 }; })()`)
    : undefined;
  const { data } = await send("Page.captureScreenshot", { format: "png", ...(clip && { clip }) });
  const png = join(tmp, `${name}.png`);
  const bytes = Buffer.from(data, "base64");
  writeFileSync(png, bytes);
  // two widths of WebP, and the size the page reserves for it
  const [pw, ph] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  const w = Math.min(1600, pw), h = Math.round((ph * w) / pw);
  ffmpeg("-i", png, "-vf", `scale=${w}:${h}`, "-c:v", "libwebp", "-quality", "86", join(OUT, `${name}.webp`));
  ffmpeg("-i", png, "-vf", `scale=${Math.round(w / 2)}:${Math.round(h / 2)}`, "-c:v", "libwebp", "-quality", "86", join(OUT, `${name}-half.webp`));
  sizes[name] = [w, h];
  made.push(name);
};
const view = (height, scale) => send("Emulation.setDeviceMetricsOverride", { width: WIDE, height, deviceScaleFactor: scale, mobile: false });

/** Runs in the page, on the assistant's screen and New run's: this computer's paths (the app's own folder,
    the runs' folders, any `more` [path, stand-in] pairs) give way to stand-ins in what is drawn, the longest
    first so that none is left in part. */
const standIns = async ({ results, home, more = [] }) => {
  const { path } = await window.__TAURI_INTERNALS__.invoke("assistant_server", { folders: [] });
  const pairs = [[path, `${home}\\AppData\\Local\\SnowMapPy\\snowmappy-mcp.exe`], ...more];
  for (const folder of document.querySelectorAll(".folders .path")) pairs.push([folder.textContent, `${home}\\Documents\\Snow\\${folder.textContent === results ? "results" : "regions"}`]);
  pairs.sort((a, b) => b[0].length - a[0].length);
  const inJson = (text) => JSON.stringify(text).slice(1, -1);
  // a path is drawn in pieces, between the places where it may break: each becomes one text, to be found whole
  for (const place of document.querySelectorAll(".page wbr")) place.remove();
  document.querySelector(".page").normalize();
  const walk = document.createTreeWalker(document.querySelector(".page"), NodeFilter.SHOW_TEXT);
  for (let node; (node = walk.nextNode()); ) for (const [real, shown] of pairs) node.nodeValue = node.nodeValue.replaceAll(inJson(real), inJson(shown)).replaceAll(real, shown);
};

let failed = false;
try {
  await open(APP);
  const hide = "html.cut * { scrollbar-width: none !important }";
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: ${JSON.stringify(hide)} })))` });
  const look = async (theme, height = HIGH, scale = 2) => {
    await page(`(localStorage.setItem("snowmappy.theme", ${JSON.stringify(theme)}), localStorage.setItem("snowmappy.motion", "on"))`);
    await view(height, scale);
    await send("Page.reload");
    await until(`document.querySelector("h1")?.firstChild?.textContent === "Your snow maps" && document.fonts.ready.then(() => document.fonts.check('16px "Reddit Sans"'))`);
    await until(`[...document.querySelectorAll(".runs b")].some((b) => b.textContent === ${JSON.stringify(NAME)})`);
  };
  const toDay = async (day) => {
    await page(`(() => { const field = document.querySelector("#day-slider"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "${day}"); field.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await until(`document.querySelector(".map")?.getAttribute("data-shown") === "${day}"`, 60);
  };
  // the run's page, with the day slider on the day with the most snow (the last day often has little)
  let snowiest, days, start;
  const openRun = async () => {
    await page(`[...document.querySelectorAll(".runs button")].find((b) => b.textContent.includes(${JSON.stringify(NAME)})).click()`);
    await until(`document.querySelector(".state")?.textContent === "Done" && !!document.querySelector(".map canvas")`, 60);
    if (snowiest == null) {
      const { snow_km2 } = await page(`window.__TAURI_INTERNALS__.invoke("region_series", { path: ${JSON.stringify(store)}, snow: { threshold: 0.4 } })`);
      [snowiest, days] = [snow_km2.indexOf(Math.max(...snow_km2)), snow_km2.length];
      // the recording starts three days before the last weeks first hold a fifth of the largest snow extent
      start = Math.max(0, snow_km2.findIndex((km2, day) => day >= days - 64 && km2 >= snow_km2[snowiest] / 5) - 3);
    }
    await toDay(snowiest);
  };

  // single cards, on a window tall enough to hold each whole
  await look("light", 2400);
  await openRun();
  await until(`!!document.querySelector(".stats dd")?.textContent`, 60);
  await shot("card-run", q(".top.meters"));
  await shot("card-pixel", cardOf(".place"));
  await shot("card-gaps", q(".card.gaps"));
  await shot("card-region", cardOf(".explore"));
  // fractional snow cover with the custom equation open (it starts from the numbers of the one in use), then back to
  // that one; choosing an equation shows FSC, so the map goes back to NDSI too
  await page(`(window.before = document.querySelector('.tiles input[name="equation"]:checked'), document.querySelector(".fsc-custom input").click())`);
  await until(`!!document.querySelector(".fsc-custom[data-open]")`);
  await shot("card-fsc", cardOf(".fsc"));
  await page(`window.before.click()`);
  await until(`!document.querySelector(".fsc-custom[data-open]")`);
  await click("Show NDSI");
  await until(`[...document.querySelectorAll(".seg button")].some((b) => b.textContent.trim() === "Show NDSI" && b.getAttribute("aria-pressed") === "true")`);
  await click("CSV of the region");
  await until(`!!document.querySelector(".save .checks")`);
  await shot("card-save", cardOf(".save"));
  await click("Snow days");
  await until(`document.querySelector(".map")?.getAttribute("data-reading") === "snow-days"`);
  await shot("card-snow-days", q(".result .card.wide"));
  // whole windows: Home with its list of runs, the assistant's screen, New run
  await look("light");
  await shot("home");
  await look("light", 1010);
  // the account page as a new person finds it, tall enough for the whole of it
  const whole = async () => view(await page(`(() => { const main = document.querySelector("main"); return innerHeight - main.clientHeight + main.scrollHeight; })()`), 2);
  answers.ee_account = NOBODY;
  await send("Page.reload");
  await until(`document.querySelector(".account")?.getAttribute("data-state") === "needed"`);
  await page(`document.querySelector(".account").click()`);
  await until(`document.querySelector("h1")?.textContent === "Earth Engine account" && !!document.querySelector(".gsi img")?.complete`);
  await whole();
  await shot("account");
  answers.ee_account = READY;
  await look("light", 1010);
  await click("Connect an AI assistant");
  await until(`document.querySelector("h1")?.firstChild?.textContent === "Connect an AI assistant" && !!document.querySelector(".entry") && !!document.querySelector(".folders .path")`);
  await whole();
  await page(`(${standIns})(${JSON.stringify({ results: dirname(store), home: "C:\\Users\\you" })})`);
  await shot("assistant");
  await view(1010, 2);
  await click("New run");
  await until(`document.querySelector("h1")?.firstChild?.textContent === "New run"`);
  await shot("new-run");
  // the dates card of a run kept up to date, from the run's own Edit and run again so that From holds its start;
  // the region and result folders New run shows give way to stand-ins, as on the assistant's screen
  await openRun();
  await click("Edit and run again");
  await until(`document.querySelector("h1")?.firstChild?.textContent === "New run" && !!document.querySelector(".folder + .found")`);
  await page(`document.querySelector(".switch input").click()`);
  await until(`document.querySelector(".switch input").checked && !!document.querySelector(".dates + .note")`);
  const snow = "C:\\Users\\you\\Documents\\Snow";
  await page(`(${standIns})(${JSON.stringify({ home: "C:\\Users\\you", more: [[dirname(store), `${snow}\\results`], [dirname(request.shapefile), `${snow}\\regions`]] })})`);
  await shot("card-kept", cardOf(".switch"));

  // the recording: the last weeks of the season played at 4x, as the Play button plays them; its still is the day with the most snow
  if (!ONLY || ONLY === "play") {
    await look("light", HIGH, 1.5);
    await openRun();
    await see(q(".result"));
    await toDay(start);
    await click("4×");
    await sleep(1500);
    const frames = [];
    onFrame = ({ data, metadata, sessionId }) => {
      frames.push({ at: metadata.timestamp, file: join(tmp, `f${String(frames.length).padStart(5, "0")}.png`) });
      writeFileSync(frames.at(-1).file, Buffer.from(data, "base64"));
      send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    };
    await send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
    await sleep(600);
    await page(`document.querySelector('[aria-label="Play the days"]').click()`);
    await until(`Number(document.querySelector(".map")?.getAttribute("data-shown")) >= ${days - 1}`, 120);
    await sleep(1600);
    await send("Page.stopScreencast");
    onFrame = null;
    if (frames.length < 20) throw new Error(`the recording has only ${frames.length} frames`);
    const list = frames.map((f, i) => `file '${f.file.replaceAll("\\", "/")}'\nduration ${Math.max(0.01, (frames[i + 1]?.at ?? f.at + 0.5) - f.at).toFixed(3)}`).join("\n");
    writeFileSync(join(tmp, "frames.txt"), `${list}\nfile '${frames.at(-1).file.replaceAll("\\", "/")}'\n`);
    const from = ["-f", "concat", "-safe", "0", "-i", join(tmp, "frames.txt"), "-vf", "scale=1600:-2,fps=30", "-an"];
    ffmpeg(...from, "-c:v", "libx264", "-crf", "27", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", join(OUT, "play.mp4"));
    await toDay(snowiest);
    await sleep(1800);
    const still = join(tmp, "still.png");
    writeFileSync(still, Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    ffmpeg("-i", still, "-vf", "scale=1600:-2", "-c:v", "libwebp", "-quality", "86", join(OUT, "play.webp"));
    const first = readFileSync(frames[0].file);
    sizes.play = [1600, 2 * Math.round((first.readUInt32BE(20) * 1600) / first.readUInt32BE(16) / 2)];
    made.push(`play (${frames.length} frames, ${(frames.at(-1).at - frames[0].at).toFixed(1)} s)`);
  }

  // the setup window's first page, as on a computer that never had SnowMapPy
  if (SETUP) {
    await close();
    await open(resolve(SETUP));
    const { version } = await page(`window.__TAURI_INTERNALS__.invoke("about")`);
    answers.about = { version, folder: "C:\\Users\\you\\AppData\\Local\\SnowMapPy", installed: null, running: false };
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] }); // as the app's pictures
    await send("Page.reload");
    await until(`document.querySelector("h1")?.textContent === "Install SnowMapPy" && document.fonts.ready.then(() => document.fonts.check('16px "Reddit Sans"'))`);
    const [width, height] = await page("[innerWidth, innerHeight]");
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: false });
    await shot("setup");
  }
} catch (e) {
  failed = true;
  console.error(String(e));
} finally {
  writeFileSync(sizesFile, JSON.stringify(sizes, null, 1) + "\n"); // also after a failure: the pictures made so far are on disk
  await close();
  try { await rm(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 }); } catch { console.log(`left behind: ${tmp}`); }
}
console.log(`${made.length} pictures in ${OUT}: ${made.join(", ")}`);
process.exit(failed ? 1 : 0);
