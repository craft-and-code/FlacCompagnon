import { build } from "vite";
import solid from "vite-plugin-solid";

// Keep the local analyzer and both workers out of the GitHub Pages build.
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
