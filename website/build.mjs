// Build SnowMapPy's website into website/dist/: the home page, the user guide, a page for IT
// administrators, the privacy policy, the terms of use and the data sources, each at its own address
// (index.html, guide/, administrators/, privacy/, terms/, data-sources/), and 404.html for a wrong one.
//
//   node website/build.mjs
//
// The legal pages come from the same files the app and its setup window show (app/legal/*.md, with
// the publisher's details from app/legal/about.json), so the website never says something the app
// does not; the guide and the administrators' page are website/src/pages/*.md. The pictures of the
// app are the real program's (src/app, made by tools/app_shots.mjs). The logo comes from
// app/src/brand/; the font is the app's Reddit Sans, with its licence, in website/fonts/. Nothing
// here needs a package.
//
// website/site.json holds the addresses: "source" the app's repository, "package" the Python
// package's. SNOWMAPPY_RELEASE, set by pages.yml, is the tag of the newest published version (v0.9.0):
// the download buttons then give its setup file. Without it they say that the first version is coming.

import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const SRC = join(HERE, "src");
const DIST = join(HERE, "dist");
const LEGAL = join(ROOT, "app", "legal");
const BRAND = join(ROOT, "app", "src", "brand");

const read = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const about = JSON.parse(read(join(LEGAL, "about.json")));
const site = JSON.parse(read(join(HERE, "site.json")));
const released = process.env.SNOWMAPPY_RELEASE?.replace(/^v/, "");
const version = released || /^version = "(.+)"/m.exec(read(join(ROOT, "Cargo.toml")))[1];
const setupFile = `${site.source}/releases/latest/download/SnowMapPy-setup.exe`;

// ------------------------------------------------------------------ the texts' Markdown
// The small part of Markdown app/src/Legal.tsx reads: "# " the title, "## " a section, "- " a list
// item, blank lines between paragraphs, [text](address) a link and `text` a name to type. The website's
// own pages also use "### ", "1. ", **bold** and ![what it shows](name), a picture of src/app.

const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The text with the publisher's details put in; a detail not decided yet says so (as in the app). */
const known = { ...site, ...about, issues: `${site.source}/issues`, download: released ? setupFile : "../#download" };
const filled = (text) => text.replace(/\{(\w+)\}/g, (_, key) => known[key] || "not published yet");

/** Plain text, with an email address or a web address in it made a link. */
function plain(text) {
  return escape(text).replace(/\b([\w.+-]+@[\w-]+(?:\.[\w-]+)+)\b|\b(https:\/\/[^\s<]+[^\s<.,;:])/g, (match, email, url) =>
    email ? `<a href="mailto:${email}">${email}</a>` : `<a href="${url}">${url}</a>`,
  );
}

/** A line's links and names. */
function inline(line) {
  return line
    .split(/(\[[^\]]+\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*)/)
    .map((part) => {
      if (/^\*\*[^*]+\*\*$/.test(part)) return `<b>${plain(part.slice(2, -2))}</b>`;
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
      if (link) return `<a href="${escape(link[2])}">${escape(link[1])}</a>`;
      if (part.startsWith("`") && part.endsWith("`") && part.length > 1) return `<code>${escape(part.slice(1, -1))}</code>`;
      return plain(part);
    })
    .join("");
}

/** A text's title and its blocks: { kind: "h" | "h3" | "ul" | "ol" | "img" | "p", text | items }. */
function parse(file) {
  const blocks = filled(read(file)).trim().split(/\n\s*\n/);
  const title = blocks[0].replace(/^# /, "");
  const items = (block, mark) => block.split(new RegExp(`\\n(?=${mark})`)).map((item) => item.replace(new RegExp(`^${mark}`), "").replace(/\n/g, " "));
  const body = blocks.slice(1).map((block) =>
    block.startsWith("## ")
      ? { kind: "h", text: block.slice(3) }
      : block.startsWith("### ")
        ? { kind: "h3", text: block.slice(4) }
        : block.startsWith("- ")
          ? { kind: "ul", items: items(block, "- ") }
          : block.startsWith("1. ")
            ? { kind: "ol", items: items(block, "\\d+\\. ") }
            : block.startsWith("![")
              ? { kind: "img", text: block }
              : { kind: "p", text: block.replace(/\n/g, " ") },
  );
  return { title, body };
}

/** A text as HTML, its sections as h2 with an id. */
function render(body) {
  return body
    .map((b) => {
      if (b.kind === "h") return `<h2 id="${slug(b.text)}">${escape(b.text)}</h2>`;
      if (b.kind === "h3") return `<h3 id="${slug(b.text)}">${escape(b.text)}</h3>`;
      if (b.items) return `<${b.kind}>\n${b.items.map((item) => `  <li>${inline(item)}</li>`).join("\n")}\n</${b.kind}>`;
      if (b.kind === "img") {
        const [, alt, name] = /^!\[([^\]]+)\]\(([\w-]+)\)$/.exec(b.text);
        return `<p class="picture"><img data-shot="${name}" sizes="(min-width: 760px) 648px, 100vw" loading="lazy" decoding="async" alt="${escape(alt)}"></p>`;
      }
      return `<p>${inline(b.text)}</p>`;
    })
    .join("\n");
}

const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// ------------------------------------------------------------------ the pages

const DOCS = [
  { file: join(SRC, "pages", "guide.md"), path: "guide", contents: true, description: "Installing SnowMapPy, connecting Earth Engine, making a run, reading the result and saving it for other programs, step by step." },
  { file: join(SRC, "pages", "administrators.md"), path: "administrators", description: "What SnowMapPy is, what it asks Google for and how to allow it, for the IT administrators of an organisation." },
  { file: join(LEGAL, "privacy.md"), path: "privacy", description: "What SnowMapPy does with information about you and with your Google user data." },
  { file: join(LEGAL, "terms.md"), path: "terms", description: "The terms of using the SnowMapPy desktop app with Google Earth Engine and the other services it relies on." },
  { file: join(LEGAL, "data.md"), path: "data-sources", description: "The datasets and software SnowMapPy is built on, with their citations." },
];

const year = (/\d{4}/.exec(about.updated || "") || [String(new Date().getFullYear())])[0];

/** The parts every page shares, filled in a template's {{name}} slots. */
function fill(template, values) {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    if (!(key in values)) throw new Error(`no value for ${match}`);
    return values[key];
  });
}

// the website's own address, once it is published: link previews need the share picture's in full
const address = about.website ? escape(about.website.replace(/\/?$/, "/")) : "";

const shared = (base) => ({
  base,
  share: (address || base) + "share.jpg",
  download: released ? escape(setupFile) : `${base}#download`,
  version: escape(version),
  publisher: escape(about.publisher || "The SnowMapPy authors"),
  year,
  updated: escape(about.updated || ""),
  contact: about.contact ? `<li>${inline(about.contact.replace(/^\[?./, (first) => first.toUpperCase()))}</li>` : "", // a label of its own here, inside a sentence in the legal texts
  canonical: address ? `<link rel="canonical" href="${address}">` : "",
});

// ------------------------------------------------------------------ the photographs' credits
// photos/credits.json was written when the photographs were fetched from Wikimedia Commons; these are
// the ones the home page shows. Their full credit (title, author, licence) is on the data sources page;
// the home page's footer links there.

const HOME = read(join(SRC, "index.html"));
const photos = JSON.parse(read(join(HERE, "photos", "credits.json"))).photos.filter((p) => p.files.some((file) => HOME.includes(file)));
const licence = (p) => (p.licence === "Public domain" ? "public domain" : `<a href="${escape(p.licenceUrl)}">${escape(p.licence)}</a>`);
const photoCredits = () =>
  `<h2 id="photographs">Photographs on this website</h2>\n<ul>\n` +
  photos.map((p) => `  <li><a href="${escape(p.page)}">${escape(p.alt)}</a> by ${escape(p.by)}, ${licence(p)}, resized and cropped for the page.</li>`).join("\n") +
  "\n</ul>";

/** The list of a long page's sections, at its top. */
const contents = (body) => `<nav class="contents" aria-label="On this page">\n<ul>\n${body.filter((b) => b.kind === "h").map((b) => `  <li><a href="#${slug(b.text)}">${escape(b.text)}</a></li>`).join("\n")}\n</ul>\n</nav>\n`;

/** The frame of the pages of text, with the page `doc` marked in its menu. */
const framed = (base, values, doc) =>
  fill(read(join(SRC, "legal.html")), {
    ...shared(base),
    ...values,
    ...Object.fromEntries(DOCS.map((d) => [`current_${d.path.replace("-", "_")}`, d === doc ? ' aria-current="page"' : ""])),
  });

function textPage(doc) {
  const { title, body } = parse(doc.file);
  const canonical = address ? `<link rel="canonical" href="${address}${doc.path}/">` : "";
  // a guide opens with its first paragraph, then the list of its sections
  const text = doc.contents ? render(body.slice(0, 1)) + "\n" + contents(body) + render(body.slice(1)) : render(body);
  const credits = doc.path === "data-sources" ? `\n${photoCredits()}` : "";
  return withShots(framed("../", { canonical, title: escape(title), description: escape(doc.description), text: text + credits }, doc), "../");
}

/** What GitHub shows for an address that does not exist, however deep: so its own links are whole addresses. */
const missingPage = () =>
  framed(address, {
    canonical: '<meta name="robots" content="noindex">',
    title: "This page does not exist",
    description: "There is no page at this address.",
    text: `<p>The address may be mistyped, or the page has moved. Start again from <a href="${address}">SnowMapPy&rsquo;s home page</a> or the <a href="${address}guide/">user guide</a>.</p>`,
  });

// ------------------------------------------------------------------ the app's pictures
// src/app holds what tools/app_shots.mjs captured from the real program showing a real result, and
// shots.json each picture's size. In the page, <img data-shot="name"> becomes that picture at two widths.

const shots = JSON.parse(read(join(SRC, "app", "shots.json")));
const used = new Set();
const withShots = (html, base = "") =>
  html.replace(/data-shot="([\w-]+)"/g, (_, name) => {
    if (!shots[name]) throw new Error(`no picture named ${name} in src/app/shots.json`);
    const [w, h] = shots[name];
    used.add(name);
    return `src="${base}app/${name}.webp" srcset="${base}app/${name}-half.webp ${Math.round(w / 2)}w, ${base}app/${name}.webp ${w}w" width="${w}" height="${h}"`;
  });

// ------------------------------------------------------------------ the method's sketch of one day
// The grid of the "how the gaps are filled" figure: a made-up mountain region (snow grows with height),
// two cloud fields (the morning and the afternoon satellite) and, for every hidden pixel, the step
// that fills it, decided as the method decides it: 1 the second satellite, 2 the day's snowline (the
// mean height of the pixels seen fully snow-covered), 3 the days around. A sketch, and labelled so.

function sketch() {
  const [W, H] = [16, 10];
  const inside = (x, y) => ((x - 7.5) / 8.3) ** 2 + ((y - 4.5) / 5.2) ** 2 + 0.06 * Math.sin(x * 1.7 + y) < 1;
  const height = (x, y) => (H - 1 - y) / (H - 1) + 0.16 * Math.sin(x * 0.75 + 0.6) + 0.07 * Math.sin(x * 0.33 + y * 1.1);
  const clouds = (...blobs) => (x, y) => blobs.some(([cx, cy, rx, ry]) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1);
  const morning = clouds([5.5, 1.2, 4.6, 2.9], [11.5, 7, 3.4, 2.2]);
  const afternoon = clouds([7.2, 0.6, 3.6, 2.4], [13.2, 7.6, 2.8, 1.8]);
  const cells = [];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const h = height(x, y);
      cells.push({ x, y, h, in: inside(x, y), level: Math.round(10 * Math.min(1, Math.max(0, (h - 0.42) / 0.36))), hidden: morning(x, y), still: morning(x, y) && afternoon(x, y) });
    }
  const full = cells.filter((c) => c.in && !c.still && c.level === 10);
  const snowline = full.reduce((sum, c) => sum + c.h, 0) / full.length;
  for (const c of cells) c.by = !c.in || !c.hidden ? 0 : !c.still ? 1 : c.h > snowline ? 2 : 3;
  const filled = [1, 2, 3].map((by) => cells.filter((c) => c.by === by).length);
  // the figure needs every step to fill something one can see
  if (filled.some((n) => n < 6)) throw new Error(`the sketch's steps fill ${filled} pixels: each needs 6 or more`);
  // the snowline as a stepped line across the columns that hold pixels
  const columns = [...Array(W).keys()].filter((x) => cells.some((c) => c.x === x && c.in));
  const edge = (x) => cells.filter((c) => c.x === x && c.h > snowline).length;
  const line = columns.map((x, i) => `${i ? "V" : `M${x} `}${edge(x)}H${x + 1}`).join("");
  return {
    cells: cells.map((c) => (c.in ? `<i class="l${c.by === 2 ? 10 : c.level}${c.by ? ` f${c.by}` : ""}"></i>` : "<i class=\"o\"></i>")).join(""),
    line,
    line_at: `${(100 * edge(columns.at(-1))) / H}%`,
    filled,
    // pixels without a value before step 1, 2, 3, 4 and at the end
    gaps: [filled[0] + filled[1] + filled[2], filled[1] + filled[2], filled[2], 0, 0],
  };
}

/** The data sources on the home page: what SnowMapPy reads (these lists of data.md) as rows, each
    item's title (after "(year). ") its name, then its links and names to type. The rest, and each
    dataset's full citation, are on the full page. */
function dataRows() {
  const { body } = parse(join(LEGAL, "data.md"));
  const rows = [];
  let group = "";
  for (const b of body) {
    if (b.kind === "h") group = b.text;
    if (b.kind !== "ul" || !["Snow cover", "Elevation", "Processing"].includes(group)) continue;
    for (const item of b.items) {
      const name = /\(\d{4}\)\. (.+?)\.\s/.exec(item)?.[1];
      if (!name) throw new Error(`data.md: no title after "(year). " in "${item}"`);
      const refs = item.match(/\[[^\]]+\]\([^)]+\)|`[^`]+`/g) || [];
      // the group's name on its first row only
      const head = item === b.items[0] ? `<span class="data__group">${escape(group)}</span>` : "";
      rows.push(`            <li>${head}<span class="data__name">${inline(name)}</span><span class="data__more">${refs.map(inline).join(" ")}</span></li>`);
    }
  }
  return rows.join("\n");
}

/** What it takes, said where one decides to download. */
const needs = `You also need a Google account and a free Google Cloud project for the satellite data: about fifteen minutes the first time, <a href="guide/#connect-earth-engine">step by step</a>.`;
const link = (key, text) => `<a class="more" href="${escape(site[key])}">${text}<svg aria-hidden="true"><use href="#i-out"/></svg></a>`;
/** What stands in the download section: the button, or where to hear of the first version. */
const get = released
  ? `<a class="btn btn--light" href="${escape(setupFile)}">Download for Windows<span class="btn__badge"><svg aria-hidden="true"><use href="#i-down"/></svg></span></a>
      <p class="get__needs">Version ${escape(version)} &middot; Windows 10 or 11 &middot; Your browser or Windows may stop to ask about a program this new: <a href="guide/#install">what to choose</a>. ${needs}</p>`
  : `<a class="btn btn--light" href="${escape(site.source)}/releases">The first version is on its way<span class="btn__badge"><svg aria-hidden="true"><use href="#i-out"/></svg></span></a>
      <p class="get__needs">For Windows 10 and 11. On the project&rsquo;s page, choose Watch, Custom, Releases, and GitHub writes to you the day it is out. ${needs}</p>`;

function homePage() {
  const { body } = parse(join(LEGAL, "data.md"));
  const lead = body.find((b) => b.kind === "p");
  const figure = sketch();
  const repos = [link("source", "The app's source code"), link("package", "The Python package")].join("\n          ");
  return withShots(
    fill(HOME, {
      ...shared(""),
      cells: figure.cells,
      snowline: figure.line,
      snowline_at: figure.line_at,
      gaps: figure.gaps.join(","),
      gaps_first: String(figure.gaps[0]),
      filled_1: String(figure.filled[0]),
      filled_2: String(figure.filled[1]),
      filled_3: String(figure.filled[2]),
      data_lead: lead ? inline(lead.text) : "",
      data_rows: dataRows(),
      repos: `<p class="links">\n          ${repos}\n        </p>`,
      get,
    }),
  );
}

// ------------------------------------------------------------------ write

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

writeFileSync(join(DIST, "index.html"), homePage());
for (const doc of DOCS) {
  mkdirSync(join(DIST, doc.path), { recursive: true });
  writeFileSync(join(DIST, doc.path, "index.html"), textPage(doc));
}
if (address) writeFileSync(join(DIST, "404.html"), missingPage());

for (const file of ["site.css", "site.js", "legal.css", "brand.css"]) copyFileSync(join(SRC, file), join(DIST, file));
// only the photographs and the app's pictures the pages show
for (const dir of ["img", "app"]) mkdirSync(join(DIST, dir), { recursive: true });
for (const p of photos) for (const file of p.files) if (HOME.includes(file)) copyFileSync(join(HERE, "photos", file), join(DIST, "img", file));
for (const name of used) for (const file of [`${name}.webp`, `${name}-half.webp`]) copyFileSync(join(SRC, "app", file), join(DIST, "app", file));
for (const file of ["play.mp4", "play.webp"]) copyFileSync(join(SRC, "app", file), join(DIST, "app", file));
copyFileSync(join(BRAND, "mark.png"), join(DIST, "img", "mark.png"));
copyFileSync(join(BRAND, "mark-light.png"), join(DIST, "img", "mark-light.png"));
cpSync(join(HERE, "fonts"), join(DIST, "fonts"), { recursive: true });
for (const file of ["share.jpg", "example-region.zip"]) copyFileSync(join(SRC, file), join(DIST, file));

console.log(`website/dist: index.html, ${DOCS.map((d) => `${d.path}/`).join(", ")}`);
console.log(`legal texts from app/legal (updated ${about.updated || "?"}; ${["publisher", "contact", "website"].filter((k) => !about[k]).join(", ") || "nothing"} not published yet)`);
console.log(released ? `the download buttons give version ${released}: ${setupFile}` : "no version is published yet, and the download buttons say so");
