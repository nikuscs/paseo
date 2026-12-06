import { describe, expect, it } from "vitest";
import { isTestFilePath, withoutTestFiles } from "./test-file-path";

describe("isTestFilePath", () => {
  it.each([
    "src/utils/format.test.ts",
    "src/components/button.spec.tsx",
    "src/types.test-d.ts",
    "src/types.spec-d.ts",
    "src/view.test.tsx.snap",
    "src/types.test.d.ts",
    "app/login.e2e.ts",
    "cypress-free/login.cy.ts",
    "pkg/server/handler_test.go",
    "lib/parser_test.py",
    "lib/test_parser.py",
    "spec_helper/user_spec.rb",
    "src/main/java/com/acme/UserServiceTest.java",
    "src/Acme/UserServiceTests.cs",
    "src/main/scala/UserSpec.scala",
    "src/main/java/com/acme/UserServiceIT.java",
    "Sources/AppTests/LoginTests.swift",
    "src/__tests__/format.ts",
    "src/__mocks__/fs.ts",
    "src/__snapshots__/view.tsx",
    "src/view.tsx.snap",
    "packages/app/e2e/helpers/login.ts",
    "test/helpers.js",
    "tests/integration/api.rs",
    "spec/models/user.rb",
    "src/test/java/com/acme/Helpers.java",
    "Tests/AppTests/Helpers.swift",
    "pkg/parser/testdata/input.json",
    "cypress/support/commands.ts",
    "playwright/fixtures.ts",
    "conftest.py",
    "vitest.config.ts",
    "jest.setup.js",
    "playwright.config.ts",
    "cypress.config.mjs",
    "playwright.profile.config.ts",
    "vitest.browser.setup.ts",
    "MyAppUITests/LoginUITests.swift",
    "Sources/MyAppUITests.swift",
    "src/main/java/com/acme/APITest.java",
    "app/src/androidTest/java/com/acme/LoginFlow.kt",
    "src/lib/parser_tests.rs",
    "base/strings_unittest.cc",
    "src/main/kotlin/UserSpec.kt",
    "src/main/groovy/UserSpec.groovy",
    "src/main/kotlin/UserServiceIT.kt",
  ])("treats %s as a test file", (path) => {
    expect(isTestFilePath(path)).toBe(true);
  });

  it.each([
    "src/latest.ts",
    "src/contest/rules.ts",
    "src/testing-library.ts",
    "src/attestation.ts",
    "src/utils/protest.py",
    "src/Latest.java",
    "src/Contest.java",
    "docs/TESTING.md",
    "src/tests.ts",
    "src/test.ts",
    "src/spec.ts",
    "src/specification/parser.ts",
    "src/e2e-config.ts",
    "README.md",
    "src/main/java/com/acme/Manifest.java",
    "src/latest_version.go",
    "src/snapshot.ts",
    "packages/markdown/cpp/EnrichedMarkdownTextSpec.h",
    "packages/markdown/cpp/EnrichedMarkdownTextSpec.cpp",
    "packages/markdown/ios/ENRMTextHitTest.h",
    "packages/markdown/ios/ENRMTextHitTest.m",
    "src/main/java/com/acme/AUDIT.java",
    "src/main/swift/FormSpec.swift",
    "src/main/java/com/acme/RequestSpec.java",
    "src/main/cpp/HitTests.cpp",
    "playwright-report/index.html",
    "src/vitest-utils.ts",
    "",
  ])("treats %s as an ordinary file", (path) => {
    expect(isTestFilePath(path)).toBe(false);
  });
});

describe("withoutTestFiles", () => {
  const files = [{ path: "src/a.ts" }, { path: "src/a.test.ts" }, { path: "e2e/login.ts" }];

  it("keeps every file when test files are shown", () => {
    expect(withoutTestFiles(files, false)).toEqual({ files, hiddenCount: 0 });
  });

  it("drops test files and counts them when test files are hidden", () => {
    expect(withoutTestFiles(files, true)).toEqual({
      files: [{ path: "src/a.ts" }],
      hiddenCount: 2,
    });
  });
});
