import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

// Worker settings and bindings live in cloudflare.config.ts. `cf build` and
// `cf dev` run Vite with this config.
export default defineConfig({
  build: {
    minify: true,
    // `cf deploy` uploads the source maps in the build output for Workers Issues.
    sourcemap: true,
  },
  plugins: [cloudflare()],
  resolve: {
    // Resolve the `@email`, `@rss`, and other path aliases from tsconfig.json.
    tsconfigPaths: true,
  },
});
