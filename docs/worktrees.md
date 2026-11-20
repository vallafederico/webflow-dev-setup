# Serving a Worktree on the Same Port

The loader in Webflow loads from `http://localhost:6545`. When agents work in several git worktrees at once, you want to look at each one in Webflow without stopping `pnpm dev`, starting it in another folder, or changing the port.

Keep one `pnpm dev` running in the main checkout and switch which worktree it builds:

```
pnpm dev:use                 # list the worktrees, ▶ marks the one being served
pnpm dev:use feat/hero       # by branch
pnpm dev:use t3-1fdd4399     # by folder name, or any part of a branch or folder name that matches only one
pnpm dev:use .               # the worktree you're in
pnpm dev:use main            # back to the main checkout
```

The dev index at `http://localhost:6545` has the same switch as a dropdown at the top, once there's more than one worktree.

## What a switch does

1. Installs the worktree's dependencies if it has no `node_modules`, with `pnpm install --frozen-lockfile --prefer-offline`. That takes a few seconds the first time.
2. Clears `dist/`, builds the worktree's `src/` and `public/` into the main checkout's `dist/`, and watches the worktree's `src/` for changes.
3. Reloads every open page. The browser console logs `[dev] serving feat/hero`, so you can tell which checkout the page in Webflow is running.

The choice is saved in `.dev-target` (gitignored), so a restart of `pnpm dev` keeps serving the same worktree. If `pnpm dev` isn't running, `pnpm dev:use` saves the choice for the next start.

## Branches without a worktree

In the main checkout, `git switch` already works: the dev server sees the files change and rebuilds. For a branch you don't want to switch to there, give it a worktree first, then serve it:

```
git worktree add ../my-project-hero feat/hero
pnpm dev:use feat/hero
```

## Limits

- The build scripts, `project.config.json` and the loader come from the checkout `pnpm dev` runs in, not from the worktree. A worktree that changes `bin/`, `project.config.json` or the build itself has to run its own server to test that. Stop the main one first, or set `WF_DEV_PORT` and open the files directly, since the Webflow loader only knows port 6545.
- Only `src/` is watched, as before. A change in `public/` shows up on the next rebuild.
- Only requests from this machine can switch (`/_dev/target`).
