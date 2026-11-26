---
name: offbrand-new-project
description: Start a new Off+Brand Webflow project from this starter, from nothing to live. Scaffolds it from github.com/vallafederico/webflow-dev-setup, creates its private repo in the itsoffbrand GitHub org, deploys it to https://<name>.itsoffbrand.dev on the team's Cloudflare account, and runs the local dev server over HTTPS. Use when someone asks to start, scaffold, create or spin up a new Off+Brand or Webflow project, or pastes the prompt from NEW-PROJECT.txt.
---

# New Off+Brand project

This takes a person from no project to a live one. You run every command. The person does one thing: they confirm the project on a web page with a code sent to their `@itsoffbrand.com` email.

When it's done:

- The project folder is on their computer, with dependencies installed and `pnpm check` passing.
- It has a private repo at `github.com/itsoffbrand/<name>`, and every push to `main` deploys.
- It's live at `https://<name>.itsoffbrand.dev`, and they have the loader to paste into Webflow.
- `pnpm dev` is running at `https://localhost:6545`.

This file may be the only one you have so far. You might be reading it from GitHub before the project exists. From step 2 on, the project folder has the rest, including `CLAUDE.md` with the project's rules. Read it once the folder exists, and follow it over anything in this file.

## Rules

- Use pnpm for everything. Never run `bun install`, `bun add` or `bun <script>`: they break `node_modules`.
- Never run `wrangler login`, make Cloudflare tokens, or ask anyone for one. Nothing here needs them.
- Never open the creator link yourself, and never look up `<name>.itsoffbrand.dev` with `curl`, `dig` or a browser before step 4 says it's live. A computer that asks too early can remember "not found" for 30 minutes. `pnpm check:live` and `pnpm loader` know how to avoid that.
- Never run `sudo`, and never type the person's password. If something needs it, they run it.
- Stop at the first check that fails, tell the person what to do in plain words, and wait.

## 1. Before you start

Get the **project name** from the person if they haven't given it. It becomes the folder, the repo `itsoffbrand/<name>` and the address `<name>.itsoffbrand.dev`. It has to be lowercase letters, digits and hyphens, for example `acme-launch`. Suggest a fixed-up name if theirs doesn't fit, and ask before using it.

Then check each row:

| Check | Command | If it fails |
|---|---|---|
| Node 22.13 or newer | `node -v` | Ask them to install Node 22 or newer from nodejs.org |
| pnpm | `pnpm -v` | `corepack enable pnpm`, or ask them to install it from pnpm.io |
| GitHub CLI signed in | `gh auth status` | Ask them to run `gh auth login`. Don't work around it |
| In the itsoffbrand org | `gh api user/memberships/orgs/itsoffbrand --jq .state` prints `active` | Ask an itsoffbrand org owner to add their GitHub account, then accept the invite |
| The name is free | `gh repo view itsoffbrand/<name>` fails with "Could not resolve" | Pick another name with them |
| Where the folder goes | Ask, if they haven't said. Default: the current folder | The folder `<name>` mustn't exist yet. Don't put it inside another git repo (`git -C <parent> rev-parse` should fail) |

They also need an `@itsoffbrand.com` email for step 4. Ask if you're not sure.

## 2. Scaffold

From the parent folder:

```bash
pnpm dlx degit vallafederico/webflow-dev-setup <name>
cd <name>
```

`degit` copies the starter without its git history. Then:

1. In `package.json`, change `"name": "webflow-dev-setup"` to `"name": "<name>"`. Change nothing else.
2. Install and check:
   ```bash
   pnpm i --frozen-lockfile
   pnpm check
   ```
   `pnpm check` should end with `Passed`, usually with warnings about the starter's example code. Warnings are fine. If it fails, stop and show the person the output.
3. Make the first commit:
   ```bash
   git init -b main
   git add -A
   git commit -m "Start <name> from webflow-dev-setup"
   ```

Now read `CLAUDE.md` in the new folder.

## 3. Create the repo and push the hosting config

```bash
pnpm team:create --json
```

Always pass `--json`. Without it, the command waits up to 15 minutes for a browser click you can't see. It takes about 30 seconds. It runs `pnpm check`, creates the private repo `itsoffbrand/<name>`, commits and pushes `project.config.json` and `wrangler.jsonc`, and prints one line of JSON:

- `ok: true` means `creatorUrl`, `deployUrl` and `links` are set. Go on to step 4.
- `ok: false` means `message` says what to fix. The table under "Reading step 1's JSON" in `.claude/skills/offbrand-team-setup/SKILL.md` maps each message to a fix. Fix it, then run the command again. It picks up where it stopped.

## 4. The person's step: Create

Send the person `creatorUrl` with these words:

> Open this link, enter the code sent to your @itsoffbrand.com email, and press **Create**. Tell me when the page says **Created**.

Then wait for their reply. Don't poll, and don't open the link yourself.

If they say the button is grey or the page refuses, ask what the page says, and send them a fresh link: run `pnpm team:create --json` again.

## 5. Wait for the first deploy

Once they say Created:

```bash
pnpm check:live --timeout 10m
```

It passes once `https://<name>.itsoffbrand.dev` serves this commit. The first build takes about a minute. If it fails with `live/*` findings, the build failed or hasn't finished: send the person the "Builds" link from step 3's `links`, and run the command again once that page shows a finished build.

## 6. HTTPS for local dev

The dev server needs a trusted certificate for `localhost`, so the staging site (`https://*.webflow.io`) can load local files. You need `certs/localhost.pem` and `certs/localhost-key.pem` in the project.

1. **Reuse a trusted one if there is one.** Look in the person's other projects, for example the project's sibling folders (`../*/certs/localhost.pem`). On macOS, `security verify-cert -c <path>/localhost.pem -p basic` prints "certificate verification successful" for one this computer trusts. Copy that whole `certs/` folder into the project.
2. **Otherwise, the person makes new ones.** Ask them to run this in the project folder. It asks for their computer password, which you mustn't handle:
   ```bash
   pnpm setup-ssl
   ```

Then turn HTTPS on, in a `.env` file in the project:

```bash
echo "USE_SSL=true" > .env
```

`certs/` and `.env` are gitignored, so they're never committed.

## 7. Run the dev server

```bash
pnpm dev
```

Run it in the background, or in a terminal the person keeps open. It should print `Server running at https://localhost:6545`. Only one dev server can use that port: if another project's `pnpm dev` is already running, ask the person whether to stop it.

## 8. The loader

```bash
pnpm loader
```

It prints the loader script. The person pastes it into Webflow under **Site settings > Custom code > Head**, replacing any loader that's there, and publishes the site. On `*.webflow.io`, the loader uses their running dev server, and the live files otherwise. The same loader is shown at `https://localhost:6545`.

## 9. Report

Tell the person, briefly:

- The folder, and the repo `https://github.com/itsoffbrand/<name>`.
- The live address `https://<name>.itsoffbrand.dev`, and that every push to `main`, by anyone with access to the repo, deploys in about a minute. The loader's address never changes, so nobody re-pastes it.
- Branch previews: push any branch and it's at `https://<branch>-<name>.ob-ops.workers.dev`. Add `?js=<that url>` to the staging site to try it.
- `pnpm check:live` after a push confirms what's live.
- The dev server's address, `https://localhost:6545`, and the loader from step 8 to paste into Webflow.
- Anything you skipped or that's still waiting on them.

## After setup

The project's own skills take over: `webflow-module-creation` for new modules, `offbrand-team-setup` for hosting questions, and the rest in `.claude/skills/`. `pnpm check` after every change, and `pnpm check:all` before saying work is done.
