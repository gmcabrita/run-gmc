import cloudflareConfig from "@cloudflare/oxlint-config";
import { recommended as effectRecommended } from "@effect/tsgo/oxlint-presets";
// package.json pins @nkzw/oxlint-config to the exact version that
// @cloudflare/oxlint-config depends on. A second copy makes oxlint fail with
// "Plugin name ... is already registered".
import nkzwConfig from "@nkzw/oxlint-config/with-sorting";
import { defineConfig } from "oxlint";

export default defineConfig({
  categories: {
    correctness: "error",
  },
  // `extends` drops preset envs, so they are declared here.
  env: {
    es2024: true,
    node: true,
    worker: true,
  },
  extends: [nkzwConfig, cloudflareConfig, effectRecommended],
  ignorePatterns: [
    ".agent/**",
    ".agents/**",
    ".claude/**",
    ".codex/**",
    ".continue/**",
    ".cursor/**",
    ".gemini/**",
    ".opencode/**",
    ".pi/**",
    ".roo/**",
    ".windsurf/**",
    ".cloudflare/**",
  ],
  overrides: [
    {
      files: ["bin/**/*.ts", "src/index.ts", "src/platform/reportError.ts"],
      rules: {
        "no-console": "off",
      },
    },
  ],
  rules: {
    complexity: ["error", { max: 12 }],
    // The Worker is built on effect/http and effect/http-api, which Effect marks unstable.
    "effecttsgo/unstable-api-usage": "off",
  },
});
