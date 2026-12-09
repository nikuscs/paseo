import type {
  CheckoutChangelistEntry,
  CheckoutChangelistsSnapshot,
} from "@getpaseo/protocol/messages";

function hasGlob(pattern: string): boolean {
  return /[*?[]/.test(pattern);
}

function escapeRegexChar(ch: string): string {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function globToRegex(pattern: string): RegExp | null {
  let out = "^";
  for (let i = 0; i < pattern.length; ) {
    const ch = pattern[i]!;
    if (ch === "*") {
      if (pattern[i + 1] === "*") {
        if (pattern[i + 2] === "/") {
          out += "(?:.*/)?";
          i += 3;
        } else {
          out += ".*";
          i += 2;
        }
      } else {
        out += "[^/]*";
        i += 1;
      }
    } else if (ch === "?") {
      out += "[^/]";
      i += 1;
    } else if (ch === "[") {
      let j = i + 1;
      if (j < pattern.length && (pattern[j] === "!" || pattern[j] === "^")) j += 1;
      if (j < pattern.length && pattern[j] === "]") j += 1;
      while (j < pattern.length && pattern[j] !== "]") j += 1;
      if (j >= pattern.length) {
        out += "\\[";
        i += 1;
      } else {
        let body = pattern.slice(i + 1, j);
        if (body.startsWith("!")) body = `^${body.slice(1)}`;
        out += `[${body}]`;
        i = j + 1;
      }
    } else {
      out += escapeRegexChar(ch);
      i += 1;
    }
  }
  out += "$";
  try {
    return new RegExp(out);
  } catch {
    return null;
  }
}

export function normalizeChangelistRelPath(raw: string): string {
  let p = raw.replaceAll("\\", "/").trim();
  while (p.startsWith("./")) p = p.slice(2);
  return p.replace(/^\/+/, "");
}

/** Matches a repo-relative file path against a git-exclude pattern (mirrors ~/.git-exclude/git-exclude.ts). */
export function matchChangelistPattern(filePath: string, pattern: string): boolean {
  const fp = normalizeChangelistRelPath(filePath);
  const pat = normalizeChangelistRelPath(pattern);
  if (!pat) return false;

  const patNoSlash = pat.replace(/\/+$/, "");
  if (fp === patNoSlash || fp.startsWith(`${patNoSlash}/`)) return true;

  if (!hasGlob(pat)) return false;

  if (pat.endsWith("/")) {
    const rx = globToRegex(`${patNoSlash}/**`);
    return rx ? rx.test(fp) : false;
  }

  const rx = globToRegex(pat);
  if (!rx) return false;
  if (!pat.includes("/")) {
    const base = fp.includes("/") ? fp.slice(fp.lastIndexOf("/") + 1) : fp;
    return rx.test(fp) || rx.test(base);
  }
  return rx.test(fp);
}

export function findMatchingChangelistEntry(
  filePath: string,
  entries: readonly CheckoutChangelistEntry[],
): CheckoutChangelistEntry | null {
  for (const entry of entries) {
    if (matchChangelistPattern(filePath, entry.pattern)) {
      return entry;
    }
  }
  return null;
}

export interface PartitionedChangelistFiles<T extends { path: string }> {
  visibleFiles: T[];
  hiddenFiles: T[];
  hiddenByListId: Map<string, T[]>;
  entryByPath: Map<string, CheckoutChangelistEntry>;
}

export function partitionFilesByChangelist<T extends { path: string }>(
  files: readonly T[],
  snapshot: CheckoutChangelistsSnapshot | null | undefined,
): PartitionedChangelistFiles<T> {
  const hiddenByListId = new Map<string, T[]>();
  const entryByPath = new Map<string, CheckoutChangelistEntry>();
  if (!snapshot || snapshot.entries.length === 0) {
    return {
      visibleFiles: [...files],
      hiddenFiles: [],
      hiddenByListId,
      entryByPath,
    };
  }

  const visibleFiles: T[] = [];
  const hiddenFiles: T[] = [];

  for (const file of files) {
    const match = findMatchingChangelistEntry(file.path, snapshot.entries);
    if (!match) {
      visibleFiles.push(file);
      continue;
    }
    hiddenFiles.push(file);
    entryByPath.set(file.path, match);
    const bucket = hiddenByListId.get(match.list) ?? [];
    bucket.push(file);
    hiddenByListId.set(match.list, bucket);
  }

  return {
    visibleFiles,
    hiddenFiles,
    hiddenByListId,
    entryByPath,
  };
}
