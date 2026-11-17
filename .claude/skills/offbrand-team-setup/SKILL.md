---
name: offbrand-team-setup
description: Set up an Off+Brand project's hosting on the team's Cloudflare account, with no Cloudflare login or token. Use when the user wants to deploy, host, connect, publish or "set up" a new project, get its deploy link or loader, or asks why a team project isn't live yet. Only for projects with a team.config.json.
---

# Off+Brand team setup

Off+Brand projects are hosted on the team's Cloudflare account at `https://<name>.itsoffbrand.dev`. The creator at `https://new.itsoffbrand.dev` makes each project, so nobody needs a Cloudflare login. The project is named after its GitHub repo in `itsoffbrand`, which `team:create` names after the folder.

There is exactly one step you can't do: the person signs in on the creator page with a code sent to their `@itsoffbrand.com` email and presses **Create**. Everything else is commands.

## Before you start

Stop at the first check that fails, and tell the person what to do.

| Check | Command | If it fails |
|---|---|---|
| It's a team project | `test -f team.config.json` | Not a team project. Use `pnpm connect` (see `docs/hosting.md`), not this skill |
| Dependencies are installed | `test -d node_modules` | Run `pnpm i`. Never `bun install` |
| GitHub login | `gh auth status` | Ask the person to run `gh auth login`. Don't work around it |
| On main, or no git repo yet | `git branch --show-current` | `git switch main` |
| Nothing uncommitted | `git status --porcelain` | Ask whether to commit it. Setup commits only its own two config files |
| Folder name | `basename "$PWD"` | Lowercase letters, digits and hyphens only. Ask before renaming |

## Steps

1. **Run the setup:**
   ```bash
   pnpm team:create --json
   ```
   It runs `pnpm check`, creates the private repo `itsoffbrand/<folder>` if there isn't one, writes and pushes `project.config.json` and `wrangler.jsonc`, and returns the creator link. It doesn't wait. It takes about 30 seconds.
2. **Hand over the link.** Give the person `creatorUrl` and these words: "Open this, enter the code sent to your @itsoffbrand.com email, and press Create. Tell me when it says Created." Then wait for their answer. Don't open the link yourself, and don't poll while waiting.
3. **Wait for the deploy:**
   ```bash
   pnpm check:live --timeout 10m
   ```
   It passes once `https://<name>.itsoffbrand.dev` serves this commit. The first build takes about a minute after Create. Exit code `1` with `live/*` findings means the build failed: send the person the build log link from step 1.
4. **Get the loader:**
   ```bash
   pnpm loader
   ```
   It prints the full loader script. Tell the person to paste it into Webflow under **Site settings > Custom code > Head**, replacing any loader that's already there, then publish the site.
5. **Report:** the live URL, the branch preview pattern and the build log, from `links` in step 1's JSON, plus the loader.

## If the person would rather do it themselves

Tell them to run this in the project folder. It does steps 1 to 4 one after the other, opens the creator, waits until they press Create, then waits for the deploy and copies the loader to the clipboard:

```bash
pnpm team:create
```

The `pnpm dev` page does the same with one button: **Connect a host > Off+Brand team > Create**.

## Reading step 1's JSON

- `ok: true`: `creatorUrl`, `deployUrl` and `links` are set.
- `ok: false`: `message` says what to fix. `check` has the end of `pnpm check`'s output when that's what failed.

| Message says | Do this |
|---|---|
| pnpm check found problems | Fix what `check` lists, commit, run step 1 again |
| `gh auth login` | Ask the person to run `gh auth login` |
| isn't in github.com/itsoffbrand | The repo is somewhere else. Ask whether to move it to the org. Don't change `origin` yourself |
| You're on "<branch>" | `git switch main`, then run step 1 again |
| can't be a project name | The repo or folder name needs lowercase letters, digits and hyphens. Ask before renaming |
| already connected to | It's on another host. Only switch with the person's say-so: `pnpm connect cloudflare --team --yes` |
| couldn't push | Usually main is behind. `git pull --rebase`, then run step 1 again |

If the creator page refuses, the person will see why. A taken name means renaming the repo. The same person can retry a failed attempt, and the retry picks up where it stopped: run step 1 again for a fresh link.

## After setup

- Push `main` to deploy. Push a branch for a preview at `https://<branch>-<name>.ob-ops.workers.dev`, and use it on staging with `?js=<preview url>`.
- `pnpm check:live` after each push confirms what's live. For a branch: `pnpm check:live --url <preview url>`.

## Don't

- Run `wrangler login`, create Cloudflare tokens, or ask the person for one. The team flow never needs them.
- Run `pnpm team:create` without `--json` yourself. It waits up to 15 minutes for a browser click you can't see.
- Look up `<name>.itsoffbrand.dev` with `curl`, `dig` or a browser before it's live. Your computer would remember "not found" for 30 minutes. `pnpm check:live` and `pnpm loader` know how to avoid that.
- Edit `routes` in `wrangler.jsonc`. A build that routes another `*.itsoffbrand.dev` host fails on purpose, because it would take another project's domain.
- Commit anything else as part of setup.
