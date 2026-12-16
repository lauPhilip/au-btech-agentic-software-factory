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
      eqeqeq: ["error", "smart"],
      "no-var": "error",
      "prefer-const": "error",
      "object-shorthand": "error",
      "no-duplicate-imports": ["error", { allowSeparateTypeImports: false }],
      "no-param-reassign": "error",
      "max-depth": ["error", 4],
      "max-nested-callbacks": ["error", 4],
      complexity: ["error", 15],
      "max-params": ["error", 5],
      "max-lines-per-function": ["error", { max: 60, skipBlankLines: true, skipComments: true }],
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
    },
  },
  {
    files: ["src/**/*.ts", "wizard/**/*.ts"],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/require-await": "error",
      "@typescript-eslint/restrict-template-expressions": "error",
      "@typescript-eslint/no-unnecessary-type-assertion": "error",
      "@typescript-eslint/prefer-nullish-coalescing": ["error", { ignorePrimitives: { string: true, number: true, boolean: true } }],
      "@typescript-eslint/switch-exhaustiveness-check": ["error", { considerDefaultExhaustiveForUnions: true }],
    },
  },
);
