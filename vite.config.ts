import { defineConfig, type Plugin } from "vite";
import vue from "@vitejs/plugin-vue";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { frontCpuCallSourcePlugin } from "./src/vite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * 中断系统演示的真实文件链路（仅 dev server）：
 * - POST /__fs-demo/append  往本地真文件追加一行（页面两个按钮都打这个端点，
 *   区别只在浏览器侧走不走流水线）
 * - GET  /__fs-demo/content 读文件内容
 * - chokidar（vite 自带 watcher）盯住该文件，变更时通过 HMR WebSocket
 *   推 'fs-demo:changed' 自定义事件给浏览器——浏览器收到后才 raise 中断。
 */
function fsDemoPlugin(): Plugin {
  const demoDir = path.resolve(__dirname, "playground/fs-demo");
  const demoFile = path.resolve(demoDir, "demo.txt");

  return {
    name: "fs-demo",
    apply: "serve",
    configureServer(server) {
      fs.mkdirSync(demoDir, { recursive: true });
      if (!fs.existsSync(demoFile)) fs.writeFileSync(demoFile, "");

      server.middlewares.use("/__fs-demo/append", (req, res) => {
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", () => {
          const { text } = JSON.parse(body || "{}");
          fs.appendFileSync(demoFile, `${text}\n`);
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ ok: true }));
        });
      });

      server.middlewares.use("/__fs-demo/content", (_req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ content: fs.readFileSync(demoFile, "utf-8") }));
      });

      // 真·文件监视器：chokidar 检测到磁盘变更 → 推给浏览器
      server.watcher.add(demoFile);
      let debounceTimer: ReturnType<typeof setTimeout> | null = null;
      server.watcher.on("change", (changedPath) => {
        if (path.resolve(changedPath) !== demoFile) return;
        // Windows 下 chokidar 对一次写入可能连发两个 change，50ms 合并
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          server.ws.send({
            type: "custom",
            event: "fs-demo:changed",
            data: {
              file: "demo.txt",
              content: fs.readFileSync(demoFile, "utf-8"),
              mtime: fs.statSync(demoFile).mtimeMs,
            },
          });
        }, 50);
      });
    },
  };
}

export default defineConfig({
  plugins: [
    vue(),
    frontCpuCallSourcePlugin({
      packageNames: ["../../src/debug", "front-cpu", "front-cpu/debug"],
    }),
    fsDemoPlugin(),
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
























