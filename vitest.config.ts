import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";
import cloudflareConfig from "./cloudflare.config.ts";

// The plugin's `config` option would load secrets from `.dev.vars` and warn in
// every test file about missing ones. Pass the runtime settings and bindings
// from cloudflare.config.ts to Miniflare instead. Tests use local KV and email
// bindings. Secrets are not loaded.
function getMiniflareOptions() {
  const { compatibilityDate, compatibilityFlags, env } = cloudflareConfig.worker;
  const bindings: Record<string, string> = {};
  const kvNamespaces: Record<string, string> = {};
  const sendEmail: Array<{ name: string }> = [];
  let versionMetadata: string | undefined;
  for (const [name, binding] of Object.entries(env)) {
    switch (binding.type) {
      case "text":
        bindings[name] = binding.value;
        break;
      case "kv":
        kvNamespaces[name] = name;
        break;
      case "send-email":
        sendEmail.push({ name });
        break;
      case "version-metadata":
        versionMetadata = name;
        break;
      // Browser Rendering only runs remotely; tests do not drive a browser.
      case "browser":
      case "secret":
        break;
    }
  }
  return {
    bindings,
    compatibilityDate,
    // Vitest 5 imports node:inspector, which workerd gates behind this flag.
    compatibilityFlags: [...compatibilityFlags, "enable_nodejs_inspector_module"],
    email: { send_email: sendEmail },
    kvNamespaces,
    versionMetadata,
  };
}

function rawTextPlugin(): Plugin {
  return {
    name: "raw-text",
    transform(_code, id) {
      if (id.endsWith(".html") || id.endsWith(".xml")) {
        const content = readFileSync(id, "utf8");
        return {
          code: `export default ${JSON.stringify(content)};`,
          map: null,
        };
      }
    },
  };
}

export default defineConfig({
  plugins: [
    rawTextPlugin(),
    cloudflareTest({
      main: cloudflareConfig.worker.entrypoint,
      miniflare: getMiniflareOptions(),
      remoteBindings: false,
    }),
  ],
  resolve: {
    // Resolve the `@email`, `@rss`, and other path aliases from tsconfig.json.
    tsconfigPaths: true,
  },
  test: {
    // With one isolate per test file, the pool's second isolate that loads the
    // Effect app layer exits during startup ("Worker exited unexpectedly during
    // started state"); the cause is not identified. Reusing isolates avoids it.
    // Test files clean up the KV keys and fetch mocks they use.
    isolate: false,
  },
});
