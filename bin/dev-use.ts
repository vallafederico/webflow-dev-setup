/**
 * `pnpm dev:use [checkout]`: point the running dev server at another worktree,
 * on the same port. With no argument it lists the worktrees. See docs/worktrees.md.
 *
 *   pnpm dev:use feat/hero     by branch
 *   pnpm dev:use t3-1fdd4399   by folder name, or any unique part of either
 *   pnpm dev:use main          back to the main checkout
 *   pnpm dev:use .             the worktree you're standing in
 */
import { CONFIG } from "./config";
import {
  checkoutLabel,
  listCheckouts,
  readSavedTarget,
  resolveCheckout,
  saveTarget,
} from "./dev-target";

const query = process.argv[2];
const checkouts = listCheckouts();
const hub = checkouts[0]?.path ?? process.cwd();
const endpoint = `${CONFIG.SERVE_ORIGIN}/_dev/target`;

async function running(): Promise<{ target: { path: string } } | null> {
  try {
    const res = await fetch(endpoint, { signal: AbortSignal.timeout(1500) });
    return res.ok ? ((await res.json()) as { target: { path: string } }) : null;
  } catch {
    return null;
  }
}

const server = await running();

if (!query) {
  const current =
    server?.target.path ?? readSavedTarget(hub, checkouts)?.path ?? hub;
  for (const c of checkouts) {
    const mark = c.path === current ? "▶" : " ";
    console.log(`${mark} ${checkoutLabel(c).padEnd(36)} ${c.path}`);
  }
  if (!server) console.log("\nThe dev server isn't running on this port.");
  process.exit(0);
}

const found = resolveCheckout(query, checkouts);
if ("error" in found) {
  console.error(found.error);
  process.exit(1);
}
const next = found.checkout;

if (!server) {
  // Picked up by the next `pnpm dev` started from the main checkout.
  saveTarget(hub, next.path);
  console.log(
    `Dev server not running. \`pnpm dev\` will serve ${checkoutLabel(next)} when it starts.`
  );
  process.exit(0);
}

console.log(`Switching to ${checkoutLabel(next)}...`);
const res = await fetch(endpoint, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ path: next.path }),
});
const body = (await res.json().catch(() => ({}))) as { error?: string };
if (!res.ok) {
  console.error(`❌ ${body.error ?? `HTTP ${res.status}`}`);
  process.exit(1);
}
console.log(`✅ Serving ${checkoutLabel(next)} on ${CONFIG.SERVE_ORIGIN}`);
