import { afterEach, describe, expect, test } from "bun:test";
import { fetchPastStaleDns } from "./check/live";
import type { ProjectConfig } from "./project-config";
import { loaderFromManifest, waitForCreator } from "./team-wait";

const CONFIG: ProjectConfig = {
  host: "cloudflare",
  name: "acme",
  deployUrl: "https://acme.itsoffbrand.dev",
  mediaUrl: null,
  previewHostSuffix: "-acme.ob-ops.workers.dev",
};

describe("waitForCreator", () => {
  test("only the right state and name count", async () => {
    const wait = waitForCreator("acme", 5000, "the-state");
    expect(wait.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d{2,5}$/);
    const back = (query: string) =>
      fetch(`${wait.origin}/_connect/created?${query}`);

    expect((await back("state=other&name=acme")).status).toBe(403);
    expect((await back("state=the-state&name=other")).status).toBe(403);
    expect((await fetch(`${wait.origin}/`)).status).toBe(404);

    const ok = await back("state=the-state&name=acme&repo=itsoffbrand/acme");
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain("Go back to your terminal");
    await wait.created;
  });

  test("gives up after the timeout", async () => {
    const wait = waitForCreator("acme", 20);
    await expect(wait.created).rejects.toThrow("Nobody pressed Create");
  });
});

describe("loaderFromManifest", () => {
  test("builds the full loader from the deployed files", () => {
    const loader = loaderFromManifest(
      {
        javascript: {
          files: [
            { path: "app.js" },
            { path: "pages/about.js" },
            { path: "app.js.map" },
          ],
        },
        css: { files: [{ path: "app.css" }] },
      },
      CONFIG,
      "http://localhost:6545"
    );
    expect(loader).toContain('var DEP = "https://acme.itsoffbrand.dev"');
    expect(loader).toContain('var PREVIEW_HOST = "-acme.ob-ops.workers.dev"');
    expect(loader).toContain('"about":"pages/about.js"');
    expect(loader).toContain('"app.css"');
    expect(loader).not.toContain("app.js.map");
  });
});

describe("fetchPastStaleDns", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  test("never asks this computer about a host public DNS doesn't have yet", async () => {
    let fetched = 0;
    globalThis.fetch = (async () => {
      fetched++;
      return new Response("{}");
    }) as unknown as typeof fetch;
    const get = fetchPastStaleDns(
      () => {},
      async () => "missing"
    );
    await expect(
      get("https://new-project.itsoffbrand.dev/build-manifest.json")
    ).rejects.toThrow("isn't in public DNS yet");
    expect(fetched).toBe(0);
  });

  test("fetches once public DNS has it, and stops asking", async () => {
    let lookups = 0;
    globalThis.fetch = (async () =>
      new Response("{}")) as unknown as typeof fetch;
    const get = fetchPastStaleDns(
      () => {},
      async () => {
        lookups++;
        return "exists";
      }
    );
    await get("https://acme.itsoffbrand.dev/build-manifest.json");
    await get("https://acme.itsoffbrand.dev/app.js");
    expect(lookups).toBe(1);
  });
});
