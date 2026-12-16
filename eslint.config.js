// ESLint setup for the factory tooling: TypeScript rules plus the 300-line file limit and comments-only-at-the-top from rules/code.md (src/lint/).
// Shipped code (src/, wizard/) also gets two type-aware rules from rules/code.md: every promise is awaited or handled, and none is passed where a plain value is expected.
import tseslint from "typescript-eslint";
import factory from "./src/lint/top-comments.ts";

export default tseslint.config(
  { ignores: ["dist/", "node_modules/"] },
  ...tseslint.configs.recommended,
  {
    plugins: { factory },
    rules: {
      "max-lines": ["error", { max: 300, skipBlankLines: true, skipComments: true }],
      "factory/top-comments": "error",
    },
  },
  {
    files: ["src/**/*.ts", "wizard/**/*.ts"],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
    },
  },
);
