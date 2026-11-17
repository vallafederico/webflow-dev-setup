import { fetchPastStaleDns } from "./check/live";
import { CONFIG } from "./config";
import { readProjectConfig } from "./project-config";
import { loaderFromManifest } from "./team-wait";

/**
 * Prints the full loader for the deployed project, the same one the `pnpm dev`
 * index page shows, from the live `build-manifest.json`. For agents and
 * terminals that can't read the dev page.
 */
export async function main(cwd = process.cwd()): Promise<number> {
  let config: ReturnType<typeof readProjectConfig>;
  try {
    config = readProjectConfig(cwd);
  } catch (error) {
    console.error((error as Error).message);
    return 1;
  }
  if (!config) {
    console.error(
      "project.config.json doesn't exist, so there's no deployment yet. With team.config.json run pnpm team:create, otherwise pnpm connect."
    );
    return 1;
  }
  const url = `${config.deployUrl}/build-manifest.json`;
  try {
    const response = await fetchPastStaleDns((message) =>
      console.error(message)
    )(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`${url} returned ${response.status}`);
    console.log(
      loaderFromManifest(await response.json(), config, CONFIG.SERVE_ORIGIN)
    );
    return 0;
  } catch (error) {
    console.error(
      `Couldn't read ${url}: ${(error as Error).message}. Run pnpm check:live to see whether the deploy is live yet.`
    );
    return 1;
  }
}

if (import.meta.main) {
  process.exit(await main());
}
