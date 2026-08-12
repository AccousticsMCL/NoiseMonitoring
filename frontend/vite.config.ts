import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": "/src",
      "plotly.js/dist/plotly": "plotly.js-dist-min",
      "plotly.js/dist/plotly.js": "plotly.js-dist-min",
    },
    dedupe: ["plotly.js-dist-min"],
  },
  optimizeDeps: {
    include: ["plotly.js-dist-min", "react-plotly.js/factory"],
  },
  server: {
    // Bind IPv4 explicitly — Windows often makes Vite listen on [::1] only,
    // which breaks http://127.0.0.1:5173 (ERR_CONNECTION_REFUSED).
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8765",
        changeOrigin: true,
      },
    },
  },
});
