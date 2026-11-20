---
name: webflow-worktree-preview
description: Show a git worktree's changes in Webflow through the one dev server on port 6545, without starting another. Use whenever you work in a git worktree (for example under ~/.t3/worktrees or .claude/worktrees) and need to run, preview, verify or show your changes in Webflow or the browser, when you're about to run `pnpm dev` outside the main checkout, or when the user asks which branch or worktree localhost is serving.
---

# Previewing a worktree in Webflow

The loader pasted into Webflow only loads from `http://localhost:6545`. One `pnpm dev` runs there, normally in the main checkout, and it can build any worktree of the repo. You switch which worktree it builds. You never start a second server.

## Do

1. See what's running and what it serves:

   ```
   pnpm dev:use
   ```

   `▶` marks the worktree being served. The last line says so if the dev server isn't running.

2. Serve your worktree. Run this from inside it:

   ```
   pnpm dev:use .
   ```

   It installs the worktree's `node_modules` if they're missing (offline, a few seconds), rebuilds, and reloads every open page. From anywhere else, pass the branch or folder name: `pnpm dev:use feat/hero`.

3. Check it took. The bundle logs which checkout built it:

   ```
   curl -s http://localhost:6545/app.js | grep -o "\[dev\] serving', \"[^\"]*\""
   ```

   In the browser console the same line reads `[dev] serving feat/hero`.

4. Tell the user which worktree localhost now serves. Other agents and the user share this one server.

## Don't

- Don't run `pnpm dev` in a worktree. Port 6545 is taken, and on another port (`WF_DEV_PORT`) Webflow can't see it.
- Don't stop or restart the user's dev server to switch.
- Don't switch away from a worktree another agent or the user is looking at unless the user asked you to preview yours. Only one worktree is served at a time. If you aren't sure, ask first, or run `pnpm check:all`, which doesn't need the dev server.
- Don't run `git switch` in the main checkout to preview a branch. Add a worktree for it (`git worktree add ../<folder> <branch>`), then `pnpm dev:use <branch>`.

## If the dev server isn't running

`pnpm dev:use .` saves the choice, and the next `pnpm dev` started in the main checkout serves your worktree. Starting the server is the user's call. Say that it isn't running, and give them the command for the main checkout: `pnpm dev`.

## If `pnpm dev:use` doesn't exist in your worktree

Your branch is older than the command. Run the main checkout's copy and pass your worktree's path:

```
pnpm -C <main checkout> dev:use "$PWD"
```

`git worktree list` prints the main checkout first.

## Limits

The build scripts (`bin/`), `project.config.json` and the loader come from the checkout running `pnpm dev`, not from your worktree. If your change is to those, previewing through the shared server won't show it. Test it with `pnpm check:all` in your worktree, which builds with your own `bin/` and its own `dist/`, and say that the change wasn't seen in Webflow.

Details: [docs/worktrees.md](../../../docs/worktrees.md).
