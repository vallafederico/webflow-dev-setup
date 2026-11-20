/**
 * Which checkout the dev server builds from. The server keeps port 6545 (the
 * one baked into the Webflow loader) and switches the source it builds
 * between git worktrees. See docs/worktrees.md.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

export interface Checkout {
  path: string;
  /** Short branch name, or null on a detached HEAD. */
  branch: string | null;
  head: string;
}

/** Where the dev server remembers its target, so a restart keeps it. Gitignored. */
const TARGET_FILE = ".dev-target";

/** Parses `git worktree list --porcelain`. Bare and prunable entries are skipped. */
export function parseWorktrees(porcelain: string): Checkout[] {
  const checkouts: Checkout[] = [];
  for (const block of porcelain.split(/\n\n+/)) {
    const lines = block.split("\n").filter(Boolean);
    const path = lines.find((l) => l.startsWith("worktree "))?.slice(9);
    if (!path) continue;
    if (lines.some((l) => l === "bare" || l.startsWith("prunable"))) continue;
    const head = lines.find((l) => l.startsWith("HEAD "))?.slice(5) ?? "";
    const ref = lines.find((l) => l.startsWith("branch "))?.slice(7);
    checkouts.push({
      path,
      head,
      branch: ref ? ref.replace(/^refs\/heads\//, "") : null,
    });
  }
  return checkouts;
}

/** Every worktree of the repo `cwd` belongs to. The first is the main checkout. */
export function listCheckouts(cwd = process.cwd()): Checkout[] {
  const result = Bun.spawnSync(["git", "worktree", "list", "--porcelain"], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode !== 0) return [];
  return parseWorktrees(result.stdout.toString()).filter((c) =>
    existsSync(c.path)
  );
}

/** `feat/x`, or the folder name and short commit on a detached HEAD. */
export function checkoutLabel(c: Pick<Checkout, "path" | "branch" | "head">) {
  return c.branch ?? `${basename(c.path)} @ ${c.head.slice(0, 7)}`;
}

/**
 * Finds a checkout by path, branch, folder name, or `main` for the main
 * checkout. A partial branch or folder name works when only one matches.
 */
export function resolveCheckout(
  query: string,
  checkouts: Checkout[]
): { checkout: Checkout } | { error: string } {
  const q = query.trim();
  if (!q) return { error: "No checkout given." };
  if (checkouts.length === 0) return { error: "No git worktrees found." };

  if (q === "main" && !checkouts.some((c) => c.branch === "main")) {
    return { checkout: checkouts[0] };
  }

  const abs = resolve(q);
  const exact =
    checkouts.find((c) => c.path === abs) ??
    checkouts.find((c) => c.branch === q) ??
    checkouts.find((c) => basename(c.path) === q);
  if (exact) return { checkout: exact };

  const partial = checkouts.filter(
    (c) => c.branch?.includes(q) || basename(c.path).includes(q)
  );
  if (partial.length === 1) return { checkout: partial[0] };

  const names = checkouts.map((c) => `  ${checkoutLabel(c)}  ${c.path}`);
  if (partial.length > 1) {
    return {
      error: `"${q}" matches more than one checkout:\n${partial
        .map((c) => `  ${checkoutLabel(c)}  ${c.path}`)
        .join("\n")}`,
    };
  }
  return {
    error: `No worktree matches "${q}". To serve a branch that has none, run \`git worktree add ../<folder> ${q}\` first. Worktrees:\n${names.join("\n")}`,
  };
}

/** The saved target, if it's still one of the repo's worktrees. */
export function readSavedTarget(hub: string, checkouts: Checkout[]) {
  const file = join(hub, TARGET_FILE);
  if (!existsSync(file)) return null;
  const path = readFileSync(file, "utf8").trim();
  return checkouts.find((c) => c.path === path) ?? null;
}

export function saveTarget(hub: string, path: string) {
  const file = join(hub, TARGET_FILE);
  if (resolve(path) === resolve(hub)) rmSync(file, { force: true });
  else writeFileSync(file, `${path}\n`);
}

/**
 * A new worktree has no node_modules, so its imports can't resolve. Installs
 * them offline from the pnpm store, which takes a few seconds.
 */
export async function ensureDeps(path: string): Promise<void> {
  if (!existsSync(join(path, "package.json"))) return;
  if (existsSync(join(path, "node_modules"))) return;
  console.log(`📦 Installing dependencies in ${path}...`);
  const proc = Bun.spawn(
    ["pnpm", "install", "--frozen-lockfile", "--prefer-offline"],
    { cwd: path, stdout: "inherit", stderr: "inherit" }
  );
  if ((await proc.exited) !== 0) {
    throw new Error(
      `pnpm install failed in ${path}. Run it there by hand, then switch again.`
    );
  }
}
