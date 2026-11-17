# Webflow Development Agent

This agent is specialized in managing the Webflow development setup, focusing on a modular JavaScript architecture and GSAP animations. Taxi.js page transitions are opt-in and off by default (steps in `docs/component-lifecycle.md`).

## Project Guidelines

- **Module System**: Follow the `data-module` pattern in `src/modules/`. `pnpm new:module <name>` writes a module that passes every rule.
- **Lifecycle**: Strictly manage `onMount`, `onDestroy`, and page transitions. `onDestroy` and `onPageOut` only run when Taxi is on.
- **Performance**: Use the built-in `Raf` and `Resize` subscription systems.
- **Webflow Designer** (`editor/handled`): a module that calls `Raf.add`, `onView` or GSAP must call `onEditor` from `@/modules/_`. Don't call `handleEditor` in modules.
- **API**: `api/` holds serverless functions that run on either Cloudflare or Vercel (`docs/hosting.md`).

## Commands

Run everything through pnpm: `pnpm i`, `pnpm dev`, `pnpm build`, `pnpm check`. Bun is the bundler and runtime those scripts call, at the version the lockfile pins. No global Bun is needed.

To host an Off+Brand project (any project with `team.config.json`), run `pnpm team:create --json`, give the person the `creatorUrl` to confirm with their email code, then run `pnpm check:live --timeout 10m` and `pnpm loader`. A person can run plain `pnpm team:create`, which does it all in one go and waits for their click. No Cloudflare login or token is ever needed. The `offbrand-team-setup` skill has the details.

Never run `bun install`, `bun add` or `bun <script>`. `bun install` replaces packages in `node_modules` and writes a `bun.lock`, and `pnpm i` then reports "Already up to date" without repairing them, so `tsc` fails with errors about `undici-types`. To recover, delete `bun.lock` and `node_modules`, then run `pnpm i --frozen-lockfile`.

## Checks

- Run `pnpm check` after every change.
- Run `pnpm check:all` before saying work is done, and report the result.
- Run `pnpm check:live` after a push.
- `pnpm fix` applies the safe autofixes.
- Machine-readable output: `./node_modules/.bin/bun run bin/check/index.ts --json`. This is the one command that skips pnpm: when a check fails, `pnpm check --json` adds an `ELIFECYCLE` line to stdout, which breaks the JSON.
- Exit codes: `0` passed, `1` findings, `2` a tool failed. A tool failure is never a pass.
- Rules and fixes are in `docs/house-rules.md`. Exceptions: `// house-ignore <rule>: <reason>` on the line above.

## Capabilities

The agent has access to several specialized skills in `.codex/skills/`, copied from `.claude/skills/` by `pnpm sync:skills`. Edit them only in `.claude/skills/`.
- `webflow-module-creation`: Standard for creating new components.
- `webflow-lifecycle-management`: Managing resources and memory.
- `webflow-interactivity-systems`: High-performance animations and tracking.
- `webflow-editor-integration`: Compatibility with the Webflow Designer.
- `webflow-page-transitions`: Opt-in client-side navigation with Taxi.js.
