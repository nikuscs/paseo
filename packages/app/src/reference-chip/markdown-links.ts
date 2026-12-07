import type { LinkReferenceInput } from "./describe";

/*
 * The links a reply's Markdown will show, found in its source. Native text can't host views,
 * so a chip there is the library's link pill, and its label and icon are given ahead of time,
 * per URL. Extra candidates are harmless: a URL no link uses is never looked up.
 */

export type MarkdownLinkCandidate = Pick<LinkReferenceInput, "url" | "sourceType" | "text">;

const MARKDOWN_LINK = /\[([^\]\n]*)\]\(\s*(<[^>\n]*>|[^)\s]+)/g;
const CODE_SPAN = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g;

export function collectMarkdownLinks(
  markdown: string,
  recognition: { text?: RegExp; inlineCode?: RegExp } | undefined,
): MarkdownLinkCandidate[] {
  const byUrl = new Map<string, MarkdownLinkCandidate>();
  const add = (candidate: MarkdownLinkCandidate) => {
    if (candidate.url && !byUrl.has(candidate.url)) byUrl.set(candidate.url, candidate);
  };
  for (const match of markdown.matchAll(MARKDOWN_LINK)) {
    const destination = match[2] ?? "";
    const url = destination.startsWith("<") ? destination.slice(1, -1) : destination;
    add({ url, sourceType: "markdown", text: match[1] });
  }
  if (recognition?.inlineCode) {
    const pattern = new RegExp(
      recognition.inlineCode.source,
      recognition.inlineCode.flags.replace("g", ""),
    );
    for (const match of markdown.matchAll(CODE_SPAN)) {
      const value = (match[2] ?? "").trim();
      if (pattern.test(value)) add({ url: value, sourceType: "inline-code" });
    }
  }
  if (recognition?.text) {
    const flags = recognition.text.flags.includes("g")
      ? recognition.text.flags
      : `${recognition.text.flags}g`;
    for (const match of markdown.matchAll(new RegExp(recognition.text.source, flags))) {
      add({ url: match[0], sourceType: "text" });
    }
  }
  return [...byUrl.values()];
}
