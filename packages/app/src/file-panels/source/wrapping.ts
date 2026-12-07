/** Markdown is prose, so its paragraphs wrap whatever Wrap lines says; code keeps its lines. */
const WRAPPED_EXTENSIONS = new Set(["md", "markdown"]);

/** The file always wraps, so the source view offers no Wrap lines toggle for it. */
export function fileAlwaysWraps(filename: string): boolean {
  const extension = filename.split(".").pop()?.toLowerCase() ?? "";
  return WRAPPED_EXTENSIONS.has(extension);
}

/** Whether the source view wraps the file's long lines. */
export function sourceWrapsLines(input: { filename: string; wrapLines: boolean }): boolean {
  return input.wrapLines || fileAlwaysWraps(input.filename);
}
