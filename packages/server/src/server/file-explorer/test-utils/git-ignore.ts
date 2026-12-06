import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { runGitCommand } from "../../../utils/run-git-command.js";
import { listDirectoryEntries, markGitIgnoredEntries } from "../service.js";

/** The sorted names of the entries in `relativePath` that `markGitIgnoredEntries` marks. */
export async function listIgnoredNames(root: string, relativePath: string): Promise<string[]> {
  const listed = await listDirectoryEntries({ root, relativePath });
  const marked = await markGitIgnoredEntries({
    root,
    directoryPath: listed.path,
    entries: listed.entries,
  });
  return marked
    .filter((entry) => entry.ignored)
    .map((entry) => entry.name)
    .sort();
}

export async function initRepoWithGitignore(directory: string, gitignore: string): Promise<void> {
  await mkdir(directory, { recursive: true });
  await runGitCommand(["init", "-q"], { cwd: directory });
  await writeFile(path.join(directory, ".gitignore"), gitignore);
}

export async function commitAll(directory: string): Promise<void> {
  await runGitCommand(["add", "-A"], { cwd: directory });
  await runGitCommand(
    ["-c", "user.email=test@example.com", "-c", "user.name=test", "commit", "-qm", "init"],
    { cwd: directory },
  );
}
