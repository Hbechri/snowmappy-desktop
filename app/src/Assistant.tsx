import { Check, Copy, FolderPlus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { backend, type Run } from "./api";
import { hasOutput, place } from "./RunActions";
import { Info, Long, Message, Segmented, StateChip } from "./ui";

type Host = "claude" | "claude-code" | "codex" | "gemini" | "other";
/** A path as one word of a command: a backslash at its end (`D:\\`) would otherwise take the closing quote with it. */
const quoted = (path: string) => `"${path.replace(/\\$/, "\\\\")}"`;
const parent = (path: string) => path.replace(/[\\/][^\\/]*$/, "").replace(/^[A-Za-z]:$/, "$&\\"); // of D:\basin.shp, D:\ and not D:
const KEPT = "snowmappy.assistant-folders";

/** What each assistant is given, and where it goes. The commands are the ones in each assistant's own documentation (read 2026-12-24); the two dashes are quoted because PowerShell drops them otherwise. */
const HOSTS: { value: Host; text: string; where: string; command?: (server: string, folders: string) => string }[] = [
  { value: "claude", text: "Claude Desktop", where: 'In Claude, choose Settings, Developer, Edit Config, and open the file it shows (claude_desktop_config.json) with Notepad. If it is empty or holds only {}, replace that with this text. If it holds something, keep it: after its first {, paste the part from "mcpServers" to its closing } and a comma. If it already has "mcpServers", paste only the "snowmappy" part right after its {, with a comma after it if something follows. If a "snowmappy" part is already there, replace it with the new one. Save, then quit Claude completely and open it again.' },
  { value: "claude-code", text: "Claude Code", where: "Run this once in a terminal. After a change of the folders, first run: claude mcp remove snowmappy --scope user", command: (server, folders) => `claude mcp add --transport stdio --scope user snowmappy "--" ${server} ${folders}` },
  { value: "codex", text: "ChatGPT (Codex)", where: "Run this once in a terminal. The ChatGPT desktop app and the Codex command line share it. Without that command line: in the ChatGPT desktop app open Settings, MCP servers, Add server, choose STDIO, and give the part after the two dashes as the command. Save, then Restart.", command: (server, folders) => `codex mcp add snowmappy "--" ${server} ${folders}` },
  { value: "gemini", text: "Gemini (Antigravity)", where: "Run this once in a terminal, with Google's Antigravity command line (agy) installed. It replaced the Gemini command line in June 2026.", command: (server, folders) => `agy mcp add snowmappy "--" ${server} ${folders}` },
  { value: "other", text: "Another", where: "Any assistant that accepts local MCP servers (Cursor, VS Code, LM Studio) takes this entry in its MCP settings file. In VS Code that is mcp-config.json in the folder .copilot of your user folder; the older mcp.json needs the word servers instead of mcpServers." },
];

const ASKS = [
  "Use SnowMapPy to check that Earth Engine is ready, then start a run for my shapefile from 2019-09-01 to 2020-09-01 and tell me when it is done.",
  "Use SnowMapPy to summarise my latest result month by month, and show me its snowiest day as a picture.",
  "With SnowMapPy, show me how the snow cover changed over the season at a snowy place of my latest result.",
];

/** Text with a button that copies it; the button says so for a moment. */
function Copied({ text, label, block }: { text: string; label: string; block?: boolean }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(timer);
  }, [done]);
  return (
    <div className={block ? "copied block" : "copied"}>
      {block ? (
        <pre className="entry" tabIndex={0} aria-label={label}>
          <Long>{text}</Long>
        </pre>
      ) : (
        <span>{text.split(/(\d{4}-\d\d-\d\d)/).map((part, i) => (i % 2 ? <time key={i}>{part}</time> : part))}</span>
      )}
      <button type="button" className="btn round quiet" aria-label={done ? "Copied" : `Copy ${label}`} onClick={() => navigator.clipboard.writeText(text).then(() => setDone(true), () => {})}>
        {done ? <Check key="done" aria-hidden="true" /> : <Copy key="copy" aria-hidden="true" />}
      </button>
      <span className="sr" role="status">
        {done && "Copied"}
      </span>
    </div>
  );
}

/**
 * How to let an AI assistant use SnowMapPy: the folders it may work in, what to give the
 * assistant, and what to ask it then. Nothing is switched on from here: the assistant's own
 * program starts the server when it has the entry.
 */
export function Assistant({ runs }: { runs: Run[] }) {
  const [server, setServer] = useState<{ path: string; found: boolean; gone: string[] } | null>(null);
  // the folders listed before on this computer, else those of the runs so far: where their shapefiles and results are
  const [folders, setFolders] = useState<string[]>(() => JSON.parse(localStorage.getItem(KEPT) ?? "null") ?? [...new Set(runs.flatMap((r) => [r.request.shapefile && parent(r.request.shapefile), r.request.out_dir]).filter((f): f is string => !!f))]);
  const list = (next: string[]) => (setFolders(next), localStorage.setItem(KEPT, JSON.stringify(next)));
  const [host, setHost] = useState<Host>("claude");
  const [problem, setProblem] = useState("");
  useEffect(() => void backend.assistantServer(folders).then(setServer, (e) => setProblem(String(e))), [folders]);

  const add = async () => {
    const folder = await backend.pickFolder("A folder the assistant may read and write in");
    if (folder && !folders.includes(folder)) list([...folders, folder]);
  };
  const there = folders.filter((folder) => !server?.gone.includes(folder)); // one that is gone is left out of the entry
  // where runs saved results the assistant does not see: a folder taken off the list, or one used since
  const within = (folder: string) => folders.some((f) => `${place(folder)}\\`.startsWith(`${place(f)}\\`));
  const unseen = folders.length > 0 ? [...new Map(runs.filter(hasOutput).map((r) => [place(r.request.out_dir), r.request.out_dir])).values()].filter((folder) => !within(folder)) : [];
  const chosen = HOSTS.find((h) => h.value === host)!;
  const entry = chosen.command
    ? chosen.command(quoted(server?.path ?? ""), there.map((folder) => `--allow-dir ${quoted(folder)}`).join(" ")).trimEnd()
    : JSON.stringify({ mcpServers: { snowmappy: { command: server?.path, args: there.flatMap((folder) => ["--allow-dir", folder]) } } }, null, 2);

  return (
    <article className="page narrow">
      <header className="page-head">
        <h1 aria-label="Connect an AI assistant">
          Connect an AI assistant
          <Info about="assistants">
            <p>An assistant such as Claude, ChatGPT or Gemini can start runs for you, follow them and describe the results. It must be a program installed on this computer: its website or phone app cannot do this. It uses your own subscription; the runs it starts appear in the list on the left.</p>
            <p>It reads and writes only inside the folders you list, cannot replace a result unless asked to, and never sees your Earth Engine account. To take the access back, remove the entry from the assistant's settings.</p>
          </Info>
        </h1>
      </header>
      {server && !server.found && (
        <p className="problem" role="alert">
          The assistant's program (snowmappy-mcp) is missing from the folder of this app. Install SnowMapPy again to get it back.
        </p>
      )}
      {problem && (
        <p className="problem" role="alert">
          <Message>{problem}</Message>
        </p>
      )}

      <section className="card">
        <h2 aria-label="1. Choose the folders it may use">
          1. Choose the folders it may use
          <Info about="the folders">
            <p>The assistant reads and writes only inside these folders, so a mistaken or misled request cannot touch the rest of your computer. They come from your runs: the folders of their shapefiles and results.</p>
            <p>With none listed, it uses the SnowMapPy folder in your user folder. The list is kept on this computer; taking a folder off it deletes nothing. Give the entry to the assistant again after a change.</p>
          </Info>
        </h2>
        {folders.length > 0 ? (
          <ul className="folders">
            {folders.map((folder) => (
              <li key={folder} className="folder">
                <output className="path">
                  <Long>{folder}</Long>
                </output>
                {server?.gone.includes(folder) && <StateChip state="interrupted">Not found</StateChip>}
                <button type="button" className="btn round quiet" aria-label={`Take ${folder} off the list`} title="Take off the list (the folder stays)" onClick={() => list(folders.filter((f) => f !== folder))}>
                  <X aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="note">None listed: it uses the SnowMapPy folder in your user folder.</p>
        )}
        {unseen.length > 0 && (
          <p className="note">
            Not listed, though runs saved results there: <Long>{unseen.join(", ")}</Long>. Add a folder to let the assistant see them.
          </p>
        )}
        <p>
          <button type="button" className="btn" onClick={add}>
            <FolderPlus aria-hidden="true" />
            Add a folder
          </button>
        </p>
      </section>

      <section className="card">
        <header className="card-head">
          <h2>2. Give this to your assistant</h2>
          <Segmented label="Assistant" value={host} onChange={setHost} options={HOSTS} />
        </header>
        {server?.found ? (
          <>
            <Copied block text={entry} label={chosen.command ? "the command" : "the entry"} />
            <p className="note">{chosen.where}</p>
          </>
        ) : (
          <p className="note">{server ? "There is nothing to give without the assistant's program." : "Finding the assistant's program."}</p>
        )}
      </section>

      <section className="card">
        <h2 aria-label="3. Then ask it">
          3. Then ask it
          <Info about="asking">
            <p>Name SnowMapPy in your request. The assistant then finds the tools by itself: they describe what they do and what they need.</p>
          </Info>
        </h2>
        <ul className="asks">
          {ASKS.map((ask) => (
            <li key={ask}>
              <Copied text={ask} label="this request" />
            </li>
          ))}
        </ul>
      </section>
    </article>
  );
}
