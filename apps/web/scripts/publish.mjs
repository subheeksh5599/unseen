// Copy the built app into the landing site so one static host serves both: / and /dashboard/.
import { cpSync, existsSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const dist = resolve(import.meta.dirname, "../dist");
const target = resolve(import.meta.dirname, "../../../site/dashboard");
if (!existsSync(resolve(dist, "index.html"))) throw new Error("apps/web/dist is missing: run vite build first");
rmSync(target, { recursive: true, force: true });
cpSync(dist, target, { recursive: true });
console.log(`published ${dist} -> ${target}`);
