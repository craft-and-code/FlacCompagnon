import { build } from "vite";
import solid from "vite-plugin-solid";

// Build the standalone test page. The site bundles the same analyzer entry.
await build({
  configFile: false,
  plugins: [solid()],
  base: "./",
  publicDir: false,
  build: {
    outDir: "prototype/wasm/dist/page",
    assetsInlineLimit: 0,
    rollupOptions: { input: "prototype/wasm/bench.html" },
  },
});
