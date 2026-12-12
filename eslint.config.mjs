import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // gerado pelo build do app de desktop e biblioteca de terceiros copiada para public/
    "desktop-tauri/src-tauri/target/**",
    "public/mediapipe/**",
  ]),
  // app de desktop antigo (Electron): CommonJS, require é o certo ali
  { files: ["desktop/**/*.js"], rules: { "@typescript-eslint/no-require-imports": "off" } },
  // _nome = sobra de propósito (desestruturar para tirar um campo)
  { rules: { "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true }] } },
]);

export default eslintConfig;
