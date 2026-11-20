import { watch, type FSWatcher } from "fs";
import { ServerWebSocket } from "bun";
import { generateResponse } from "./generateResponse";
import { liveReloadCode } from "./live-reload";
import { CONFIG } from "./config";
import { copyPublicToDist } from "./copy-public";
import { handleConnect } from "./connect-panel";
import { getBunDefine } from "./public-asset-origin";
import type { BuildConfig } from "bun";
import { existsSync, rmSync } from "fs";
import { join, resolve } from "path";
import { getPageFiles } from "./pages";
import { readFileSync } from "fs";
import {
  checkoutLabel,
  ensureDeps,
  listCheckouts,
  readSavedTarget,
  saveTarget,
  type Checkout,
} from "./dev-target";

let currentBuildResult: any = null;
const clients = new Set<ServerWebSocket<unknown>>();

/** This checkout. Its bin/ builds, its dist/ is served, its project.config.json is read. */
const HUB = process.cwd();
const DIST = join(HUB, "dist");

/** The checkout whose src/ and public/ get built. Switch it with `pnpm dev:use`. */
let target: Checkout = (() => {
  const checkouts = listCheckouts(HUB);
  const saved = readSavedTarget(HUB, checkouts);
  return (
    saved ??
    checkouts.find((c) => c.path === HUB) ?? {
      path: HUB,
      branch: null,
      head: "",
    }
  );
})();

function targetInfo() {
  return {
    path: target.path,
    branch: target.branch,
    label: checkoutLabel(target),
    home: target.path === HUB,
  };
}

/** Entry points in the target, as absolute paths so the hub can build any checkout. */
function entrypoints() {
  const src = join(target.path, "src");
  const app = ["app.ts", "app.js"].find((f) => existsSync(join(src, f)));
  return {
    js: [
      ...(app ? [join(src, app)] : []),
      ...getPageFiles(target.path).map((page) => join(src, "pages", page)),
    ],
    css: CONFIG.css.entrypoints.map((p) => join(target.path, p)),
  };
}

// Add SSL configuration
const useSSL = process.env.USE_SSL === "true";
const ssl = useSSL
  ? (() => {
      const keyPath = resolve("./certs/localhost-key.pem");
      const certPath = resolve("./certs/localhost.pem");

      if (!existsSync(keyPath) || !existsSync(certPath)) {
        console.error("\n❌ SSL certificates not found!");
        console.error("To use SSL, you need to generate certificates first.");
        console.error("You can generate them using mkcert:");
        console.error(
          "1. Install mkcert: https://github.com/FiloSottile/mkcert"
        );
        console.error("2. Run: mkcert -install");
        console.error("3. Run: mkcert localhost");
        console.error("4. Move the generated files to ./certs/ directory\n");
        process.exit(1);
      }

      return {
        key: readFileSync(keyPath),
        cert: readFileSync(certPath),
      };
    })()
  : undefined;

// Separate build function
async function rebuildFiles() {
  console.log("🔄 Rebuilding...");
  try {
    // Build JS files
    const entries = entrypoints();
    const result = await Bun.build({
      ...(CONFIG.bun as BuildConfig),
      entrypoints: entries.js,
      root: join(target.path, "src"),
      outdir: DIST,
      define: getBunDefine(),
    });

    // Build CSS files separately
    const cssResult = await Bun.build({
      entrypoints: entries.css,
      outdir: DIST,
      experimentalCss: true,
      sourcemap: "external",
      target: "browser",
    } as BuildConfig);

    // Process JS files
    for (const output of result.outputs) {
      if (output.path.endsWith(".js")) {
        const content = await Bun.file(output.path).text();
        const liveReloadUrls = `"${CONFIG.SERVE_ORIGIN}"`;
        const wsProtocol = useSSL ? "wss" : "ws";

        await Bun.write(
          output.path,
          content +
            (process.env.NODE_ENV !== "production"
              ? "\n" +
                liveReloadCode
                  .replace("PORT_NUMBER", CONFIG.SERVE_PORT.toString())
                  .replace("ORIGIN_URL", liveReloadUrls)
                  .replace("WS_PROTOCOL", wsProtocol)
                  .replace("TARGET_LABEL", JSON.stringify(targetInfo().label))
              : "")
        );
      }
    }

    await copyPublicToDist(target.path, DIST);

    currentBuildResult = { outputs: [...result.outputs, ...cssResult.outputs] };
    clients.forEach((client) => client.send("reload"));
    console.log(`✅ Build complete (${checkoutLabel(target)})`);
  } catch (error) {
    console.error("❌ Build failed:", error);

    if (!currentBuildResult) {
      throw error;
    }
  }
}

// Start the server once
const server = Bun.serve({
  port: CONFIG.SERVE_PORT,
  tls: ssl,
  fetch(req, self) {
    const url = new URL(req.url);

    // Handle WebSocket connections
    if (url.pathname === "/_reload") {
      const upgraded = server.upgrade(req);
      if (!upgraded) {
        return new Response("Failed to upgrade", { status: 400 });
      }
      return;
    }

    if (url.pathname === "/_dev/target") {
      return handleTarget(req, self.requestIP(req)?.address);
    }

    if (url.pathname.startsWith("/_connect")) {
      return handleConnect(req, {
        ip: self.requestIP(req)?.address,
        onConnected: rebuildFiles,
      });
    }

    return generateResponse(url.pathname, currentBuildResult?.outputs || [], {
      target: targetInfo(),
      checkouts: listCheckouts(HUB).map((c) => ({
        path: c.path,
        label: checkoutLabel(c),
      })),
    });
  },
  websocket: {
    open(ws: ServerWebSocket<unknown>) {
      clients.add(ws);
    },
    close(ws: ServerWebSocket<unknown>) {
      clients.delete(ws);
    },
    message() {},
  },
});

console.log(
  `Server running at ${useSSL ? "https" : "http"}://localhost:${
    CONFIG.SERVE_PORT
  }`
);

let watcher: FSWatcher | undefined;

/** Rebuilds on any change under the target's src/, including a `git switch` there. */
function watchTarget() {
  watcher?.close();
  const src = join(target.path, "src");
  if (!existsSync(src)) return;
  watcher = watch(src, { recursive: true }, async (event, filename) => {
    if (!filename) return;
    console.log(`File ${filename} has been ${event}`);
    try {
      await rebuildFiles();
    } catch (error) {
      console.error("❌ Build failed:", error);
      // Don't crash the server, just log the error
    }
  });
}

let switching = false;

/** Builds another checkout on the same port, then reloads every open page. */
async function switchTarget(next: Checkout) {
  await ensureDeps(next.path);
  target = next;
  saveTarget(HUB, next.path);
  console.log(`🔀 Serving ${checkoutLabel(next)} (${next.path})`);
  watchTarget();
  // The last checkout's page files would otherwise still be served.
  rmSync(DIST, { recursive: true, force: true });
  currentBuildResult = null;
  await rebuildFiles();
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

/**
 * GET: the current target and every worktree. POST {"path"}: switch to it.
 * Loopback only, and POST needs a JSON body, so a web page can't trigger a
 * switch without a CORS preflight this server never answers.
 */
async function handleTarget(req: Request, ip: string | undefined) {
  if (!ip || !/^(127\.|::1$|::ffff:127\.)/.test(ip)) {
    return json({ error: "Only from this machine." }, 403);
  }
  const checkouts = listCheckouts(HUB);
  if (req.method === "GET") {
    return json({
      target: targetInfo(),
      checkouts: checkouts.map((c) => ({ ...c, label: checkoutLabel(c) })),
    });
  }
  if (req.method !== "POST") return json({ error: "GET or POST." }, 405);
  if (!req.headers.get("content-type")?.includes("application/json")) {
    return json({ error: "Send a JSON body." }, 415);
  }
  const body = (await req.json().catch(() => null)) as { path?: string } | null;
  const next = checkouts.find((c) => c.path === resolve(body?.path ?? ""));
  if (!next) {
    return json({ error: `Not a worktree of this repo: ${body?.path}` }, 404);
  }
  if (switching) return json({ error: "A switch is already running." }, 409);
  switching = true;
  try {
    await switchTarget(next);
    return json({ target: targetInfo() });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return json({ target: targetInfo(), error: message }, 500);
  } finally {
    switching = false;
  }
}

if (target.path !== HUB) {
  console.log(`🔀 Serving ${checkoutLabel(target)} (${target.path})`);
  await ensureDeps(target.path);
}
watchTarget();

// Initial build
rebuildFiles();
