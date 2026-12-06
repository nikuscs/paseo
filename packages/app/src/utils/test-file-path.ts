/**
 * Whether a repository path looks like a test, a test fixture or test tooling. Matching is by
 * whole path segment and by naming convention, so `latest.ts` or `contest/` stay ordinary files.
 */
export function isTestFilePath(path: string): boolean {
  const segments = path.split(/[\\/]/).filter(Boolean);
  const fileName = segments.at(-1);
  if (!fileName) return false;
  const directories = segments.slice(0, -1);
  if (directories.some((segment) => TEST_DIRECTORIES.has(segment.toLowerCase()))) return true;
  return TEST_FILE_NAME_PATTERNS.some((pattern) => pattern.test(fileName));
}

const TEST_DIRECTORIES = new Set([
  "__tests__",
  "__mocks__",
  "__snapshots__",
  "__fixtures__",
  "test",
  "tests",
  "spec",
  "specs",
  "testdata",
  "e2e",
  "cypress",
  "playwright",
]);

const SUFFIX_TEST_EXTENSIONS =
  "java|kt|kts|scala|sc|groovy|cs|fs|vb|swift|m|mm|php|dart|cpp|cc|cxx|c|h|hpp";

const TEST_FILE_NAME_PATTERNS: readonly RegExp[] = [
  // foo.test.ts, foo.spec.jsx, foo.e2e.ts, foo.cy.ts (Cypress), foo.test.d.ts
  /\.(test|spec|e2e|cy)\.[^.]+(\.[^.]+)*$/i,
  // foo_test.go, foo_test.py, foo_test.exs, foo_spec.rb
  /_(test|spec)\.[^.]+$/i,
  // test_foo.py (pytest)
  /^test_.+\.py$/i,
  // FooTest.java, FooTests.cs, FooSpec.scala, FooIT.java: a capitalised suffix after a word.
  new RegExp(`[a-z0-9](Tests?|Specs?|IT)\\.(${SUFFIX_TEST_EXTENSIONS})$`),
  // Jest snapshots
  /\.snap$/i,
  // Test runner configuration and setup
  /^conftest\.py$/,
  /^(jest|vitest|playwright|cypress|karma)\.(config|setup|conf)\.[^/]+$/i,
];

/** The files to show, and how many test files `hideTestFiles` took out. */
export function withoutTestFiles<Entry extends { path: string }>(
  files: Entry[],
  hideTestFiles: boolean,
): { files: Entry[]; hiddenCount: number } {
  if (!hideTestFiles) return { files, hiddenCount: 0 };
  const visible = files.filter((file) => !isTestFilePath(file.path));
  return { files: visible, hiddenCount: files.length - visible.length };
}
