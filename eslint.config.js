import js from "@eslint/js";
import tseslint from "typescript-eslint";
import { defineConfig } from "eslint/config";

export default defineConfig([
  { ignores: ["frontend/public/**", "**/node_modules/**", "**/dist/**", "docs/**", "reference_files/**", "design/**"] },
  js.configs.recommended,
  tseslint.configs.strict,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      "no-console": ["error", { allow: ["warn", "error"] }],
    },
  },
  // The customer and staff app (audit 7 Dec, F-07): the same rules; "_" marks a value left out on purpose, and "!" is
  // kept for DOM lookups that always exist (the root element).
  {
    files: ["frontend/**"],
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", destructuredArrayIgnorePattern: "^_" }],
      "@typescript-eslint/no-non-null-assertion": "off",
    },
  },
  { files: ["**/*.cjs"], languageOptions: { sourceType: "commonjs", globals: { module: "writable" } } },
  { files: ["scripts/**", "packages/db/src/migrate-cli.ts"], rules: { "no-console": "off" } },
  { files: ["frontend/scripts/**"], languageOptions: { globals: { process: "readonly", console: "readonly" } }, rules: { "no-console": "off" } },
]);
