// Build the whole site for Vercel's Build Output API (v3), so `vercel deploy --prebuilt`
// uploads exactly what was tested here:
//   /            landing (site/index.html)
//   /dashboard/  the app (apps/web, built into site/dashboard)
//   /v1/*        the relayer, bundled into one Node function
//
//   node scripts/vercel/build.mjs      then      npx vercel deploy --prebuilt --prod

import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const out = resolve(root, ".vercel/output");

execFileSync("pnpm", ["--filter", "@unseen/web", "build"], { cwd: root, stdio: "inherit" });

rmSync(out, { recursive: true, force: true });
cpSync(resolve(root, "site"), resolve(out, "static"), { recursive: true, filter: (p) => !p.endsWith("vercel.json") });

const fn = resolve(out, "functions/api/relayer.func");
mkdirSync(fn, { recursive: true });
await build({
  entryPoints: [resolve(root, "apps/relayer/src/vercel.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  outfile: resolve(fn, "index.mjs"),
  // Some dependencies still call require(); give the ESM bundle one.
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: "info",
});
writeFileSync(
  resolve(fn, ".vc-config.json"),
  JSON.stringify({ runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, maxDuration: 60 }, null, 2),
);

const security = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];
writeFileSync(
  resolve(out, "config.json"),
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: "/(.*)", headers: Object.fromEntries(security.map((h) => [h.key, h.value])), continue: true },
        { src: "/v1/(.*)", dest: "/api/relayer?path=$1" },
        { src: "/(dashboard|app)", status: 301, headers: { Location: "/dashboard/" } },
        { handle: "filesystem" },
        { src: "/dashboard/(.*)", dest: "/dashboard/index.html" },
      ],
    },
    null,
    2,
  ),
);
console.log(`built ${out}`);
