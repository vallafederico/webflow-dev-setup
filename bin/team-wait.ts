import { generateLoaderScript } from "./generateResponse";
import type { ProjectConfig } from "./project-config";

export interface CreatorWait {
  /** Where the creator sends the browser back: `http://127.0.0.1:<port>`. */
  origin: string;
  state: string;
  /** Resolves when the creator sends the browser back for this state and name. */
  created: Promise<void>;
  stop(): void;
}

const page = (title: string, text: string) =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:16px system-ui;max-width:32rem;margin:4rem auto;line-height:1.5"><h1 style="font-size:1.4rem">${title}</h1><p>${text}</p>`;

/**
 * Listens on a free local port for the creator's redirect back, the same one
 * the dev page gets at `/_connect/created`. Only a request with this run's
 * random state and the project's name counts, so another site can't fake it.
 * The creator accepts `http://127.0.0.1:<port>` as a return address.
 */
export function waitForCreator(
  name: string,
  timeoutMs: number,
  state: string = crypto.randomUUID()
): CreatorWait {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const created = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname !== "/_connect/created")
        return new Response("Not found", { status: 404 });
      if (
        url.searchParams.get("state") !== state ||
        url.searchParams.get("name") !== name
      )
        return new Response(
          page(
            "Not this project",
            "This link isn't from the command that's waiting. Nothing was changed."
          ),
          { status: 403, headers: { "Content-Type": "text/html" } }
        );
      queueMicrotask(resolve);
      return new Response(
        page(
          `Created ${name}`,
          "The first build is running. Go back to your terminal: it's waiting for the deploy and will print the loader."
        ),
        { headers: { "Content-Type": "text/html; charset=utf-8" } }
      );
    },
  });
  const timer = setTimeout(
    () =>
      reject(
        new Error(
          `Nobody pressed Create within ${Math.round(timeoutMs / 60_000)} minutes.`
        )
      ),
    timeoutMs
  );
  const stop = () => {
    clearTimeout(timer);
    // Not forced, so the "Created" page that resolved the wait still gets sent.
    server.stop();
  };
  created.then(stop, stop);
  return { origin: `http://127.0.0.1:${server.port}`, state, created, stop };
}

interface ManifestFiles {
  javascript?: { files?: { path?: unknown }[] };
  css?: { files?: { path?: unknown }[] };
}

/** The full loader for a deployed project, from its `build-manifest.json`. */
export function loaderFromManifest(
  manifest: ManifestFiles,
  config: ProjectConfig,
  localUrl: string
): string {
  const paths = (files: { path?: unknown }[] | undefined) =>
    (files ?? [])
      .map((file) => file.path)
      .filter((path): path is string => typeof path === "string");
  const js = paths(manifest.javascript?.files).filter((path) =>
    path.endsWith(".js")
  );
  const css = paths(manifest.css?.files).filter((path) =>
    path.endsWith(".css")
  );
  const appJs = js.includes("app.js") ? "app.js" : null;
  return generateLoaderScript(
    appJs,
    js.filter((path) => path !== "app.js"),
    css,
    config.deployUrl,
    localUrl,
    config.previewHostSuffix
  );
}
