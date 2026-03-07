import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import path from "path";
import { fileURLToPath } from "url";
import { frontCpuCallSourcePlugin } from "./src/vite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig({
  plugins: [
    vue(),
    frontCpuCallSourcePlugin({
      packageNames: ["../../src/debug", "front-cpu", "front-cpu/debug"],
    }),
  ],
  root: "playground",
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    port: 3000,
    open: true,
  },
  build: {
    outDir: "../dist-playground",
    emptyOutDir: true,
  },
});
























