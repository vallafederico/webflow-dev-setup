import { spawn } from "node:child_process";
import { parseArgs } from "node:util";
import {
  main as checkLive,
  fetchPastStaleDns,
  parseDuration,
} from "./check/live";
import { CONFIG } from "./config";
import { createRunner, projectLinks } from "./connect";
import { readProjectConfig } from "./project-config";
import { createGit, readTeamConfig, TEAM_CONFIG_FILE } from "./team";
import { prepareTeamProject } from "./team-setup";
import { loaderFromManifest, waitForCreator } from "./team-wait";

const USAGE = `Usage: pnpm team:create [--no-wait] [--no-open] [--json] [--skip-check] [--timeout 15m]

Sets this project up on the team's Cloudflare account, with no Cloudflare login,
one step after the other:

  1. pnpm check
  2. creates the GitHub repo in the team's org if there isn't one (needs gh)
  3. writes the config, commits those two files and pushes main
  4. opens the creator: sign in with your work email and press Create
  5. waits for the creator to send the browser back, then for the first deploy
  6. prints the live links and the loader for Webflow

  --no-wait     Stop after printing the creator link (step 4). Then run pnpm check:live
  --no-open     Print the creator link instead of opening it
  --json        Print one JSON object, for scripts and agents. Implies --no-wait
  --skip-check  Don't run pnpm check first
  --timeout     How long to wait for Create to be pressed. Default 15m`;
function openInBrowser(url: string): void {
  const command =
    process.platform === "darwin"
      ? "open"
      : process.platform === "win32"
        ? "explorer"
        : "xdg-open";
  spawn(command, [url], { stdio: "ignore", detached: true }).unref();
}

const step = (n: number, text: string) => console.log(`\n[${n}/6] ${text}`);

/** Runs the fast checks, quietly unless they fail. */
async function runFastChecks(
  cwd: string
): Promise<{ ok: boolean; output: string }> {
  const proc = Bun.spawn([process.execPath, "run", "bin/check/index.ts"], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { ok: code === 0, output: `${stdout}${stderr}`.trim() };
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (process.platform !== "darwin") return false;
  try {
    const proc = Bun.spawn(["pbcopy"], { stdin: "pipe" });
    proc.stdin.write(text);
    await proc.stdin.end();
    return (await proc.exited) === 0;
  } catch {
    return false;
  }
}

export async function main(
  argv: string[],
  cwd = process.cwd()
): Promise<number> {
  let flags: {
    "no-open"?: boolean;
    "no-wait"?: boolean;
    "skip-check"?: boolean;
    json?: boolean;
    timeout?: string;
    help?: boolean;
  };
  try {
    flags = parseArgs({
      args: argv,
      options: {
        "no-open": { type: "boolean" },
        "no-wait": { type: "boolean" },
        "skip-check": { type: "boolean" },
        json: { type: "boolean" },
        timeout: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    }).values;
  } catch (error) {
    console.error(
      `${error instanceof Error ? error.message : error}\n\n${USAGE}`
    );
    return 1;
  }
  if (flags.help) {
    console.log(USAGE);
    return 0;
  }
  const timeoutMs = parseDuration(flags.timeout ?? "15m");
  if (!timeoutMs) {
    console.error(`--timeout ${flags.timeout} isn't a duration, like 15m.`);
    return 1;
  }
  const json = Boolean(flags.json);
  const wait = !json && !flags["no-wait"];
  const fail = (message: string, extra: Record<string, unknown> = {}) => {
    if (json) console.log(JSON.stringify({ ok: false, message, ...extra }));
    else console.error(`\n${message}`);
    return 1;
  };

  const team = readTeamConfig(cwd);
  if (!team)
    return fail(
      `There's no valid ${TEAM_CONFIG_FILE}, so this project has no team to set up with. Use pnpm connect instead.`
    );

  // The deploy can only match a pushed commit, so other uncommitted work would
  // make the wait at the end fail after the project was already created.
  if (wait) {
    const git = createGit(cwd);
    if ((await git(["rev-parse", "--verify", "HEAD"])).code === 0) {
      const dirty = (await git(["status", "--porcelain"])).stdout
        .split("\n")
        .filter(Boolean)
        .filter(
          (line) => !/ (project\.config\.json|wrangler\.jsonc)$/.test(line)
        );
      if (dirty.length > 0)
        return fail(
          `There are uncommitted changes:\n${dirty.join("\n")}\nCommit or stash them, then run pnpm team:create again. Setup only commits its two config files.`
        );
    }
  }

  if (!flags["skip-check"]) {
    if (!json) step(1, "Checking the project (pnpm check)");
    const check = await runFastChecks(cwd);
    if (!check.ok) {
      if (!json) console.error(check.output);
      return fail(
        "pnpm check found problems. Fix them, then run pnpm team:create again.",
        { check: check.output.split("\n").slice(-40).join("\n") }
      );
    }
    if (!json) console.log("Passed.");
  }

  if (!json)
    step(
      2,
      `Creating the repo if needed, and pushing the config to ${team.githubOrg}`
    );
  const result = await prepareTeamProject({
    cwd,
    team,
    git: createGit(cwd),
    gh: createGit(cwd, "gh"),
    run: createRunner(cwd),
    fetch,
  });
  if (!result.ok) {
    if (!json) for (const line of result.log) console.log(line);
    return fail(result.message, { log: result.log });
  }
  if (!json) {
    for (const line of result.log) console.log(line);
    console.log(`Pushed ${result.repo}.`);
  }

  const config = readProjectConfig(cwd);
  if (!config)
    return fail("The config wasn't written. Run pnpm team:create again.");
  const links = projectLinks(config, team.cloudflare.accountId);

  if (!wait) {
    const url = result.link();
    if (json) {
      console.log(
        JSON.stringify({
          ok: true,
          name: result.name,
          repo: result.repo,
          repoId: result.repoId,
          creatorUrl: url,
          deployUrl: config.deployUrl,
          links,
          next: [
            "A person opens creatorUrl, signs in with their work email and presses Create. An agent can't do this step.",
            "Then run: pnpm check:live --timeout 10m",
          ],
        })
      );
      return 0;
    }
    console.log(`\nLast step, in the browser:\n  ${url}\n`);
    console.log(
      `Sign in with your ${team.name} email and press Create. Then run pnpm check:live to wait for the deploy, and pnpm dev for the loader.`
    );
    if (!flags["no-open"]) openInBrowser(url);
    return 0;
  }

  step(3, `Creating the project on ${team.name}, in the browser`);
  const creator = waitForCreator(result.name, timeoutMs);
  const url = result.link({ state: creator.state, return: creator.origin });
  console.log(
    `${flags["no-open"] ? "Open" : "Opening"} this link. Sign in with your ${team.name} email and press Create:\n\n  ${url}\n`
  );
  if (!flags["no-open"]) openInBrowser(url);
  console.log("Waiting for you to press Create... (Ctrl-C to stop)");
  try {
    await creator.created;
  } catch (error) {
    return fail(
      `${error instanceof Error ? error.message : error} Run pnpm team:create again. If you did press Create, run pnpm check:live instead.`
    );
  }
  console.log("Created. The first build has started.");

  step(
    4,
    `Waiting for ${config.deployUrl} to serve this commit (about a minute)`
  );
  const live = await checkLive(["--timeout", "10m"], { root: cwd });
  if (live !== 0)
    return fail(
      "The first deploy didn't go live. Open the build log below, fix what it says, push, and run pnpm check:live.\n" +
        links.map((link) => `  ${link.label.padEnd(16)} ${link.url}`).join("\n")
    );

  step(5, "Live");
  for (const link of links)
    console.log(`  ${link.label.padEnd(16)} ${link.url}`);

  step(6, "The loader for Webflow");
  try {
    const response = await fetchPastStaleDns(() => {})(
      `${config.deployUrl}/build-manifest.json`,
      { cache: "no-store" }
    );
    const loader = loaderFromManifest(
      await response.json(),
      config,
      CONFIG.SERVE_ORIGIN
    );
    console.log(`\n${loader}\n`);
    console.log(
      (await copyToClipboard(loader))
        ? "Copied to the clipboard. Paste it into the site's custom code in Webflow (Site settings > Custom code > Head)."
        : "Paste it into the site's custom code in Webflow (Site settings > Custom code > Head)."
    );
  } catch {
    console.log("Run pnpm dev and copy the loader from its index page.");
  }
  console.log(
    "\nFrom now on: push main to deploy, push a branch for a preview, and run pnpm check:live after a push."
  );
  return 0;
}

if (import.meta.main) {
  process.exit(await main(process.argv.slice(2)));
}
