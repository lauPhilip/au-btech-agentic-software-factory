// A small Markdown reader for agent messages and proposals: fenced code blocks (a fence closes only on one at least as long, so nested
// fences in a PR body stay inside), headings, lists, tables, quotes and paragraphs, plus inline code, bold, italics and links.
// It returns plain data; the views render it as text, never as HTML.

export type Span = { kind: "text" | "code" | "strong" | "em"; text: string } | { kind: "link"; text: string; href: string };
export type Block =
  | { kind: "code"; lang: string; text: string }
  | { kind: "heading"; level: number; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "table"; rows: string[][] }
  | { kind: "quote" | "para"; text: string };

const FENCE = /^\s*(`{3,}|~{3,})\s*([\w+-]*)\s*$/;
const ITEM = /^\s*([-*+]|\d+[.)])\s+(.*)$/;

export function parse(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let para: string[] = [];
  const end = () => {
    if (para.length) blocks.push({ kind: "para", text: para.join("\n") });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = FENCE.exec(line);
    const last = blocks.at(-1);
    if (fence) {
      end();
      const body: string[] = [];
      const close = new RegExp(`^\\s*${fence[1][0] === "`" ? "`" : "~"}{${fence[1].length},}\\s*$`);
      while (++i < lines.length && !close.test(lines[i])) body.push(lines[i]);
      blocks.push({ kind: "code", lang: fence[2], text: body.join("\n") });
    } else if (/^#{1,6} /.test(line)) {
      end();
      const [, hashes, title] = /^(#+) (.*)$/.exec(line)!;
      blocks.push({ kind: "heading", level: hashes.length, text: title.trim() });
    } else if (ITEM.test(line)) {
      end();
      const [, mark, item] = ITEM.exec(line)!;
      const ordered = /\d/.test(mark);
      if (last?.kind === "list" && last.ordered === ordered) last.items.push(item);
      else blocks.push({ kind: "list", ordered, items: [item] });
    } else if (/^\s*\|.*\|\s*$/.test(line)) {
      end();
      if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue;
      const row = line.trim().slice(1, -1).split("|").map((c) => c.trim());
      if (last?.kind === "table") last.rows.push(row);
      else blocks.push({ kind: "table", rows: [row] });
    } else if (line.startsWith(">")) {
      end();
      const quote = line.replace(/^>\s?/, "");
      if (last?.kind === "quote") last.text += `\n${quote}`;
      else blocks.push({ kind: "quote", text: quote });
    } else if (line.trim()) para.push(line);
    else end();
  }
  end();
  return blocks;
}

const INLINE = /(`+)([\s\S]+?)\1|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|\*([^*\s][^*]*)\*/g;

export function inline(text: string): Span[] {
  const spans: Span[] = [];
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) spans.push({ kind: "text", text: text.slice(at, m.index) });
    if (m[1]) spans.push({ kind: "code", text: m[2].trim() });
    else if (m[3]) spans.push({ kind: "strong", text: m[3] });
    else if (m[4]) spans.push({ kind: "link", text: m[4], href: m[5] });
    else spans.push({ kind: "em", text: m[6] });
    at = m.index + m[0].length;
  }
  if (at < text.length) spans.push({ kind: "text", text: text.slice(at) });
  return spans;
}
