/**
 * Whether a repository path looks like a test, a test fixture or test tooling. Matching is by
 * whole path segment and by naming convention, so `latest.ts` or `contest/` stay ordinary files.
 * Tests that live inside the code they test (Rust `#[cfg(test)]`, Zig, Elm) have no path to match.
 */
export function isTestFilePath(path: string): boolean {
  const segments = path.split(/[\\/]/).filter(Boolean);
  const fileName = segments.at(-1);
  if (!fileName) return false;
  const directories = segments.slice(0, -1);
  if (directories.some((segment, index) => isTestDirectory(segment, directories[index - 1]))) {
    return true;
  }
  return TEST_FILE_NAME_PATTERNS.some((pattern) => pattern.test(fileName));
}

function isTestDirectory(segment: string, parent: string | undefined): boolean {
  if (TEST_DIRECTORIES.has(segment.toLowerCase())) return true;
  if (TEST_DIRECTORY_PATTERNS.some((pattern) => pattern.test(segment))) return true;
  if (hasTestDirectoryToken(segment)) return true;
  // Gradle and Kotlin Multiplatform source sets: src/commonTest, src/jvmTest, src/integrationTest
  return parent === "src" && GRADLE_TEST_SOURCE_SET.test(segment);
}

// `test`, `tests`, `e2e`, `__tests__` and Flutter's `integration_test` match as directory tokens.
const TEST_DIRECTORIES = new Set([
  "__mocks__",
  "__snapshots__",
  "__fixtures__",
  "spec",
  "testdata",
  "cypress",
  "playwright",
  // Android: src/androidTest/; Gradle: src/testFixtures/
  "androidtest",
  "testfixtures",
  // Perl
  "t",
  // R
  "testthat",
]);

/**
 * Compound folder names: e2e-tests, integration_tests, tests-e2e, test-utils, __test__. `spec`
 * is not a token (api-spec and openapi-spec hold production code), and neither is `testing`
 * (Go's testing helpers, testing-library). `ab-test` is an A/B experiment, not a test.
 */
function hasTestDirectoryToken(segment: string): boolean {
  const tokens = segment.toLowerCase().split(/[-_.]+/);
  return tokens.some(
    (token, index) =>
      TEST_DIRECTORY_TOKENS.has(token) && !(token === "test" && tokens[index - 1] === "ab"),
  );
}

const TEST_DIRECTORY_TOKENS = new Set(["test", "tests", "e2e"]);

const TEST_DIRECTORY_PATTERNS: readonly RegExp[] = [
  // .NET test projects: MyApp.Tests, MyApp.UnitTests, MyApp.IntegrationTests, MyApp.Test, MyApp.Specs
  /^[A-Za-z0-9_.]+\.((Unit|Integration|Functional|Acceptance)?Tests?|Specs)$/,
  // Xcode test targets: MyAppTests, MyAppUITests
  /^[A-Z][A-Za-z0-9]*Tests$/,
];

const GRADLE_TEST_SOURCE_SET = /^[a-z][A-Za-z0-9]*Test$/;

const TEST_SUFFIX_EXTENSIONS =
  "java|kt|kts|scala|sc|groovy|cs|fs|vb|swift|m|mm|php|dart|cpp|cc|cxx|c|h|hpp|hs";
// Kotest, ScalaTest and Hspec name suites `FooSpec`; elsewhere `Spec` is too common a word (RN
// codegen emits `FooSpec.h`).
const SPEC_SUFFIX_EXTENSIONS = "scala|sc|groovy|kt|kts|hs";
// Maven Failsafe integration tests.
const INTEGRATION_TEST_SUFFIX_EXTENSIONS = "java|kt|kts|scala|groovy";
// `test_foo` modules: pytest, Ruby minitest, C and C++ harnesses, OCaml.
const TEST_PREFIX_EXTENSIONS = "py|rb|c|cc|cpp|cxx|ml";

// Data and documents named like tests are not tests (openapi.spec.yaml, schema_spec.json,
// fixtures.test.json): a test or spec name only counts when the final extension is code.
const DATA_EXTENSION = "ya?ml|json|md|mdx|txt|toml|xml|html";

const TEST_FILE_NAME_PATTERNS: readonly RegExp[] = [
  // foo.test.ts, foo.spec.jsx, foo.test-d.ts (type tests), foo.spec.ts.snap, foo.e2e.ts
  new RegExp(`^(?!.*\\.(${DATA_EXTENSION})$).*\\.(test|spec)(-d)?(\\.[^.]+)+$`, "i"),
  new RegExp(`^(?!.*\\.(${DATA_EXTENSION})$).*\\.e2e(\\.[^.]+)+$`, "i"),
  // Cypress loads only scripts: foo.cy.ts, foo.cy.jsx, foo.cy.mjs. `.cy.` also marks Welsh
  // locale data (devise.cy.yml, messages.cy.xlf).
  /\.cy\.[cm]?[jt]sx?$/i,
  // foo_test.go, foo_test.py, foo_test.clj, foo_tests.rs, foo_unittest.cc
  /_(tests?|unittest)\.[^.]+$/i,
  // foo_spec.rb, foo_spec.lua
  new RegExp(`_spec\\.(?!(${DATA_EXTENSION})$)[^.]+$`, "i"),
  // test_foo.py, test_foo.rb, test_foo.cpp, test_foo.ml
  new RegExp(`^test_.+\\.(${TEST_PREFIX_EXTENSIONS})$`, "i"),
  // R testthat: test-foo.R, test_foo.R
  /^test[-_].+\.r$/i,
  // Django test modules
  /^tests\.py$/,
  // FooTest.java, FooTests.cs, MyAppUITests.swift, APITest.java, FooTest.hs. `HitTest` is a
  // hit-testing API.
  new RegExp(`[A-Za-z0-9](?<!Hit)Tests?\\.(${TEST_SUFFIX_EXTENSIONS})$`),
  new RegExp(`[A-Za-z0-9]Specs?\\.(${SPEC_SUFFIX_EXTENSIONS})$`),
  new RegExp(`[a-z0-9]IT\\.(${INTEGRATION_TEST_SUFFIX_EXTENSIONS})$`),
  // Erlang Common Test
  /_SUITE\.erl$/,
  // Perl and Bats test scripts
  /\.(t|bats)$/,
  // Jest snapshots
  /\.snap$/i,
  // Test runner configuration and setup, e.g. vitest.config.ts, playwright.profile.config.ts,
  // vitest.workspace.ts, jest.preset.js
  /^conftest\.py$/,
  /^(jest|vitest|playwright|cypress|karma)(\.[^.]+)*\.(config|setup|conf|workspace|preset)\.[^.]+$/i,
  // Create React App setup, Elixir ExUnit helper, Julia test entry point
  /^setupTests\.(js|jsx|ts|tsx)$/,
  /^test_helper\.exs$/,
  /^runtests\.jl$/,
];

export interface TestFileSplit<Entry> {
  /** The files to show. */
  files: Entry[];
  /** How many test files `hideTestFiles` took out. */
  hiddenCount: number;
}

export function withoutTestFiles<Entry extends { path: string }>({
  files,
  hideTestFiles,
}: {
  files: Entry[];
  hideTestFiles: boolean;
}): TestFileSplit<Entry> {
  if (!hideTestFiles) return { files, hiddenCount: 0 };
  const visible = files.filter((file) => !isTestFilePath(file.path));
  return { files: visible, hiddenCount: files.length - visible.length };
}
