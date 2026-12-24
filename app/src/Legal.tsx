import { X } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import about from "../legal/about.json";
import data from "../legal/data.md?raw";
import privacy from "../legal/privacy.md?raw";
import terms from "../legal/terms.md?raw";
import { backend } from "./api";

// The legal texts of app/legal, the same files the setup program and the website show. They are
// written in a small part of Markdown: "# " the title, "## " a section, "- " a list item, blank
// lines between paragraphs, [text](address) a link and `text` a name to type.

export const DOCS = { privacy, terms, data };
/** The user guide, on the website. */
export const GUIDE = `${about.website}guide/`;
export type Doc = keyof typeof DOCS;

/** The text with the publisher's details put in; a detail not decided yet says so. */
const filled = (text: string) => text.replace(/\{(\w+)\}/g, (_, key: string) => (about as Record<string, string>)[key] || "not published yet");

/** A line's links and names. Links open in the system browser, through the backend's list of pages. */
function inline(line: string): ReactNode[] {
  return line.split(/(\[[^\]]+\]\([^)]+\)|`[^`]+`)/).map((part, k) => {
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (link)
      return (
        <button key={k} type="button" className="link" onClick={() => backend.openLink(link[2])}>
          {link[1]}
        </button>
      );
    if (part.startsWith("`") && part.endsWith("`") && part.length > 1) return <code key={k}>{part.slice(1, -1)}</code>;
    return part;
  });
}

/** The title of a text and its body, as elements. */
export function readDoc(doc: Doc) {
  const [title, ...rest] = filled(DOCS[doc]).trim().split(/\n\s*\n/);
  return { title: title.replace(/^# /, ""), body: prose(rest.join("\n\n")) };
}

/** Sections, lists and paragraphs as elements: never HTML, as the notes of a new version come from the web. */
export function prose(text: string): ReactNode[] {
  return text.trim().split(/\n\s*\n/).map((block, k) =>
    /^###? /.test(block) ? (
      <h3 key={k}>{block.replace(/^#+ /, "")}</h3>
    ) : block.startsWith("- ") ? (
      <ul key={k}>
        {block.split(/\n(?=- )/).map((item, i) => (
          <li key={i}>{inline(item.slice(2).replace(/\n/g, " "))}</li>
        ))}
      </ul>
    ) : (
      <p key={k}>{inline(block.replace(/\n/g, " "))}</p>
    ),
  );
}

/** A link that opens one of the texts in a drawer at the side of the window. */
export function LegalLink({ doc, children, className = "link" }: { doc: Doc; children: ReactNode; className?: string }) {
  const drawer = useRef<HTMLDialogElement>(null);
  const { title, body } = readDoc(doc);
  return (
    <>
      <button type="button" className={className} onClick={() => drawer.current?.showModal()}>
        {children}
      </button>
      {/* the drawer hangs from the page itself: the link may sit inside a paragraph, where a dialog may not */}
      {createPortal(
        <dialog ref={drawer} className="drawer legal" aria-label={title}>
          <header className="drawer-head">
            <div>
              <h2>{title}</h2>
            </div>
            <button type="button" className="btn round quiet" aria-label="Close" onClick={() => drawer.current?.close()}>
              <X aria-hidden="true" />
            </button>
          </header>
          <div className="legal-text">{body}</div>
        </dialog>,
        document.body,
      )}
    </>
  );
}
