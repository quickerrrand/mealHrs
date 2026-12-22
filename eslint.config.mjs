// ESLint for apps/api and packages/* (EG-14). apps/web keeps its own Next config.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

export default tseslint.config(
  { ignores: ["**/node_modules/**", "**/dist/**", "**/coverage/**", "apps/web/**", "mockup/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      globals: globals.node,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // Fastify plugins and Promise-returning repository interfaces are async by contract.
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: false }],
    },
  },
  { files: ["**/*.test.ts", "**/test-helpers.ts"], rules: { "@typescript-eslint/no-explicit-any": "off" } },
  { files: ["**/*.mjs", "**/vitest.config.ts"], ...tseslint.configs.disableTypeChecked },
);
