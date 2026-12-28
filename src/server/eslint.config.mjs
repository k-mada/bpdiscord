import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";
import jsxA11y from "eslint-plugin-jsx-a11y";

import { a11yTsx } from "../../eslint.a11y.mjs";

export default tseslint.config(
  { ignores: ["dist", "coverage"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["wrapped/page/*.js"],
    languageOptions: { sourceType: "script", globals: globals.browser },
  },
  a11yTsx(jsxA11y),
  {
    // Stays at error; a month column takes keyboard focus to show its count, as hover does.
    files: ["wrapped/page/MonthColumns.tsx"],
    rules: { "jsx-a11y/no-noninteractive-tabindex": ["error", { tags: ["li"], roles: ["tabpanel"] }] },
  },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      globals: { ...globals.node, ...globals.es2021 },
    },
    rules: {
      // TS owns undefined-name detection; the core rule misfires on globals
      // (vitest's describe/it/expect are used un-imported in tests).
      "no-undef": "off",
      "@typescript-eslint/no-explicit-any": "warn",
      // Allow the Express Request / NodeJS ProcessEnv augmentations in types.ts.
      "@typescript-eslint/no-namespace": ["error", { allowDeclarations: true }],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { args: "none", ignoreRestSiblings: true },
      ],
    },
  },
);
