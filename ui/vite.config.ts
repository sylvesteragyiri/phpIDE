import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// dist/ is emptied on each build so stale bundles never get embedded in the Go binary;
// .gitkeep is written back because main.go's //go:embed needs the folder in a fresh checkout.
const keepDist: Plugin = {
  name: "phpide-keep-dist",
  apply: "build",
  closeBundle() {
    writeFileSync(resolve(import.meta.dirname, "dist/.gitkeep"), "");
  },
};

// The JavaScript the window loads before it can show anything: the entry chunk
// and every chunk it imports statically (KI-19). Lazy views, languages, xterm.js
// and the language server UI are not counted.
const STARTUP_BUDGET = 700_000;
const startupBudget: Plugin = {
  name: "phpide-startup-budget",
  apply: "build",
  generateBundle(_, bundle) {
    const entry = Object.values(bundle).find((c) => c.type === "chunk" && c.isEntry);
    if (!entry || entry.type !== "chunk") return;
    const seen = new Set<string>();
    let bytes = 0;
    const visit = (name: string) => {
      const c = bundle[name];
      if (seen.has(name) || !c || c.type !== "chunk") return;
      seen.add(name);
      bytes += Buffer.byteLength(c.code);
      c.imports.forEach(visit);
    };
    visit(entry.fileName);
    const line = `startup JS: ${(bytes / 1000).toFixed(1)} kB in ${seen.size} chunks (budget ${STARTUP_BUDGET / 1000} kB)`;
    if (bytes > STARTUP_BUDGET) this.warn(line);
    else this.info(line);
  },
};

export default defineConfig({
  plugins: [react(), keepDist, startupBudget],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    // startup JS has its own budget above; this flags any single chunk that grows large
    chunkSizeWarningLimit: 700,
  },
});
