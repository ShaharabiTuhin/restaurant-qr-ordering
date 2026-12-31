import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Public demo build: client only, demo data in the browser (see
// stubs/space-sdk/client.js). Production is Laravel + MySQL.
export default defineConfig({
  root: "client",
  plugins: [react(), tailwindcss()],
  resolve: { alias: [
    { find: "@hatch/space-sdk/client", replacement: new URL("./stubs/space-sdk/client.js", import.meta.url).pathname },
    { find: "@hatch/space-sdk/fields", replacement: new URL("./stubs/space-sdk/fields.js", import.meta.url).pathname },
  ] },
  build: { outDir: "../dist", emptyOutDir: true,
    rollupOptions: { output: { manualChunks: {
      react: ["react", "react-dom"],
      query: ["@tanstack/react-query"],
      supabase: ["@supabase/supabase-js"],
      icons: ["lucide-react"],
    } } } },
});
