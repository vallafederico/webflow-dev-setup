import { CONFIG } from "./config";
import {
  connectedPanelHtml,
  connectFormHtml,
  escapeHtml,
  PANEL_CSS,
} from "./connect-panel";
import { readProjectConfig, type ProjectConfig } from "./project-config";

interface BuildOutput {
  path: string;
}

export function generateLoaderScript(
  appJs: string | null,
  pageJs: string[],
  cssFiles: string[],
  deployUrl: string,
  localUrl: string,
  previewHostSuffix: string
): string {
  const cssArray = cssFiles.map((f) => `"${f}"`).join(", ");
  const hasPages = pageJs.length > 0;

  const pagesMap = hasPages
    ? `{${pageJs
        .map((f) => {
          const slug = f.replace(/^pages\//, "").replace(/\.js$/, "");
          return `"${slug}":"${f}"`;
        })
        .join(",")}}`
    : null;

  const fallback = appJs ? `"${appJs}"` : "null";

  // With no host yet there is no deployment to fall back to, and an empty DEP
  // would request /app.js from the Webflow site itself.
  const connected = deployUrl !== "";

  // Classic (non-module) scripts do not need crossOrigin to run, so it is not
  // set. Localhost is only reachable from the machine running `pnpm dev` — phones
  // viewing webflow.io must skip it or they race a failed request every load.
  return `<script>
(function(d,h,host){
  var isWF = host.endsWith(".webflow.io");
  var DEP = "${deployUrl}";
  var LOC = "${localUrl}";
  var PREVIEW_HOST = "${previewHostSuffix}";

  // Branch previews, staging only: ?js=<preview url>&css=<preview url>.
  // ?js=none / ?css=none skip loading that part entirely (debugging).
  // Remembered for the tab so reloads stay on the preview; ?js=off clears it.
  function preview(key){
    var k="wf-preview-"+key, v=new URLSearchParams(location.search).get(key);
    try{
      if(v==="off"){ sessionStorage.removeItem(k); return null; }
      if(v===null) v=sessionStorage.getItem(k);
    }catch(e){}
    if(!v) return null;
    v=v.replace(/^["']|["']$/g,"");
    if(v==="none"){
      try{ sessionStorage.setItem(k,v); }catch(e){}
      return v;
    }
    try{ var u=new URL(v.indexOf("://")<0 ? "https://"+v : v); }catch(e){ u=null; }
    // Anyone can craft a staging link, so only accept our preview hosts.
    // endsWith("") is true for every host, so an empty suffix must refuse.
    if(!PREVIEW_HOST || !u || u.protocol!=="https:" || !u.hostname.endsWith(PREVIEW_HOST)){
      console.warn("[loader] ignoring "+key+" preview, not an https *"+PREVIEW_HOST+" URL:", v);
      return null;
    }
    try{ sessionStorage.setItem(k,u.origin); }catch(e){}
    return u.origin;
  }
  var JS_DEP = isWF ? preview("js") : null;
  var CSS_DEP = isWF ? preview("css") : null;
  if(JS_DEP || CSS_DEP) console.info("[loader] preview", { js: JS_DEP || DEP, css: CSS_DEP || DEP });

  // Phones/tablets cannot reach the developer's localhost; skip it there.
  // ?local=1 tries it anyway (iOS Simulator shares the Mac's localhost) and
  // is kept for the tab; ?local=0 forces the deploy and clears it.
  var LOCAL = new URLSearchParams(location.search).get("local"), forceLocal = LOCAL==="1";
  try{
    if(LOCAL==="1") sessionStorage.setItem("wf-local","1");
    if(LOCAL==="0") sessionStorage.removeItem("wf-local");
    forceLocal = sessionStorage.getItem("wf-local")==="1";
  }catch(e){}
  var tryLocal = isWF && !JS_DEP && !CSS_DEP && LOCAL!=="0" && (forceLocal || !matchMedia("(pointer: coarse)").matches);

  function loadScript(src){
    var s=d.createElement("script");
    s.src=src;
    s.defer=true;
    h.appendChild(s);
    return s;
  }

  // Injected scripts ignore defer, so a cached bundle can run before <body>
  // exists. A tag written while the parser runs is parser-inserted and keeps
  // defer. Only safe synchronously: document.write after parsing (or from a
  // callback) would wipe the page, hence the currentScript check.
  function deferScript(src){
    if(d.readyState==="loading" && d.currentScript){
      d.write('<script defer src="'+src.replace(/"/g,"&quot;")+'"><\\/script>');
    } else {
      loadScript(src);
    }
  }

  function loadCSS(href){
    var l=d.createElement("link");
    l.rel="stylesheet"; l.href=href;
    h.appendChild(l);
    return l;
  }

  var css = [${cssArray}];
${
  hasPages
    ? `
  var pages = ${pagesMap};
  var slug = location.pathname.replace(/^\\/|\\/$/g,"").split("/")[0];
  var js = pages[slug] || ${fallback};`
    : `
  var js = ${fallback};`
}

  function loadFromDeploy(){
${
  connected
    ? `    if(CSS_DEP!=="none") css.forEach(function(f){ loadCSS((CSS_DEP || DEP)+"/"+f); });
    if(js && JS_DEP!=="none") deferScript((JS_DEP || DEP)+"/"+js);`
    : `    console.warn("[loader] local only: nothing loads without the dev server. Run pnpm connect and paste the loader again.");`
}
  }

  if(!isWF || !tryLocal){
    loadFromDeploy();
    return;
  }
${
  connected
    ? `
  if(js){
    var p=d.createElement("link");
    p.rel="preload"; p.as="script"; p.href=DEP+"/"+js;
    h.appendChild(p);
  }
  css.forEach(function(f){
    var p=d.createElement("link");
    p.rel="preload"; p.as="style"; p.href=DEP+"/"+f;
    h.appendChild(p);
  });
`
    : ""
}
  css.forEach(function(f){
    var l=loadCSS(LOC+"/"+f);
    l.onerror=function(){ ${connected ? `loadCSS(DEP+"/"+f);` : "loadFromDeploy();"} };
  });
  if(js){
    var s=loadScript(LOC+"/"+js);
    s.onerror=function(){ ${connected ? `loadScript(DEP+"/"+js);` : "loadFromDeploy();"} };
  }

})(document,document.head,location.hostname);
</script>`;
}

function readConfigSafe(): {
  config: ProjectConfig | null;
  error: string | null;
} {
  try {
    return { config: readProjectConfig(), error: null };
  } catch (error) {
    return {
      config: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Which checkout the dev server builds, and the ones it can switch to. */
export interface DevTargetView {
  target: { path: string; label: string; home: boolean };
  checkouts: { path: string; label: string }[];
}

function targetPanelHtml(view: DevTargetView | undefined): string {
  if (!view || view.checkouts.length < 2) return "";
  const options = view.checkouts
    .map(
      (c) =>
        `<option value="${escapeHtml(c.path)}"${c.path === view.target.path ? " selected" : ""}>${escapeHtml(c.label)} · ${escapeHtml(c.path)}</option>`
    )
    .join("");
  return `<div class="target-panel">
          <label>Serving <select id="dev-target">${options}</select></label>
          <span id="dev-target-status" class="tag">Same port, so the loader in Webflow doesn't change. <code>pnpm dev:use &lt;branch&gt;</code> does the same.</span>
        </div>
        <script>
          document.getElementById('dev-target').addEventListener('change', async (e) => {
            const status = document.getElementById('dev-target-status');
            e.target.disabled = true;
            status.textContent = 'Switching and building...';
            const res = await fetch('/_dev/target', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ path: e.target.value }),
            });
            const body = await res.json().catch(() => ({}));
            if (res.ok) location.reload();
            else { status.textContent = body.error || 'Switch failed'; e.target.disabled = false; }
          });
        </script>`;
}

function generateIndexHtml(outputs: BuildOutput[], view?: DevTargetView) {
  const { config, error: configError } = readConfigSafe();
  const hasConfig = config !== null;
  const deployUrl = config?.deployUrl ?? "";
  const previewHostSuffix = config?.previewHostSuffix ?? "";

  const protocol = process.env.USE_SSL === "true" ? "https" : "http";
  const localUrl = `${protocol}://localhost:${CONFIG.SERVE_PORT}`;

  const allJs = outputs
    .filter((o) => o.path.endsWith(".js") && !o.path.endsWith(".js.map"))
    .map((o) => o.path.split("/dist/")[1]);

  const appJs = allJs.find((f) => f === "app.js") ?? null;
  const pageJs = allJs.filter((f) => f !== "app.js");

  const cssFiles = outputs
    .filter((o) => o.path.endsWith(".css"))
    .map((o) => o.path.split("/dist/")[1]);

  const loaderScript = !configError
    ? generateLoaderScript(
        appJs,
        pageJs,
        cssFiles,
        deployUrl,
        localUrl,
        previewHostSuffix
      )
    : null;

  const jsLinks = allJs
    .map((relativePath) => {
      const isPage = pageJs.includes(relativePath);
      const slug = relativePath.replace(/\.js$/, "");
      const badge = isPage
        ? ` <span style="font-size:0.75em;opacity:0.6">(/&ZeroWidthSpace;${slug})</span>`
        : appJs === relativePath && pageJs.length > 0
          ? ` <span style="font-size:0.75em;opacity:0.6">(fallback)</span>`
          : "";
      return `<li>
        <a href="/${relativePath}" target="_blank" class="main-link">${relativePath}</a>${badge}
        <code class="tag">&lt;script defer src="${localUrl}/${relativePath}"&gt;&lt;/script&gt;</code>
        ${
          hasConfig
            ? `<code class="tag">&lt;script defer src="<a href="${deployUrl}/${relativePath}" target="_blank">${deployUrl}/${relativePath}</a>"&gt;&lt;/script&gt;</code>`
            : ""
        }
      </li>`;
    })
    .join("\n");

  const cssLinks = cssFiles
    .map(
      (relativePath) => `<li>
        <a href="/${relativePath}" target="_blank" class="main-link">${relativePath}</a>
        <code class="tag">&lt;link rel="stylesheet" href="${localUrl}/${relativePath}"&gt;</code>
        ${
          hasConfig
            ? `<code class="tag">&lt;link rel="stylesheet" href="<a href="${deployUrl}/${relativePath}" target="_blank">${deployUrl}/${relativePath}</a>"&gt;</code>`
            : ""
        }
      </li>`
    )
    .join("\n");

  const mapLinks = outputs
    .filter((output) => output.path.endsWith(".js.map"))
    .map((output) => {
      const relativePath = output.path.split("/dist/")[1];
      return `<li class="map-file"><a href="/${relativePath}" target="_blank" class="main-link">${relativePath}</a></li>`;
    })
    .join("\n");

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <title>Generated Files</title>
        <style>
          :root {
            --bg-color: #ffffff;
            --text-color: #333333;
            --link-color: #0066cc;
            --code-bg: #f5f5f5;
            --code-color: #666666;
            --border-color: #dee2e6;
            --notice-bg: #f8f9fa;
            --notice-text: #495057;
            --hover-bg: #e6ffe6;
          }

          @media (prefers-color-scheme: dark) {
            :root {
              --bg-color: #1a1a1a;
              --text-color: #e0e0e0;
              --link-color: #66b3ff;
              --code-bg: #2d2d2d;
              --code-color: #a0a0a0;
              --border-color: #404040;
              --notice-bg: #2d2d2d;
              --notice-text: #e0e0e0;
              --hover-bg: #1a331a;
            }
          }

          body { 
            font-family: system-ui; 
            padding: 2rem;
            background-color: var(--bg-color);
            color: var(--text-color);
          }
          a { 
            color: var(--link-color); 
            text-decoration: none; 
          }
          a:hover { text-decoration: underline; }
          .main-link { font-weight: bold; }
          ul { list-style: none; padding: 0; }
          li { margin: 0.5rem 0; }
          .map-file { font-size: 0.8em; opacity: 0.5; }
          h2, h3 { margin-top: 2rem; }
          h2:first-child { margin-top: 0; }
          .tag {
            display: block;
            margin-top: 0.25rem;
            font-size: 0.9em;
            color: var(--code-color);
            font-family: monospace;
          }
          .tag a {
            color: var(--link-color);
          }
          .loader-box {
            background-color: var(--code-bg);
            padding: 1rem;
            border-radius: 4px;
            margin-top: 0.5rem;
            cursor: pointer;
            position: relative;
            transition: background-color 0.3s ease;
          }
          .loader-box.copied {
            background-color: var(--hover-bg);
          }
          .loader-box pre {
            margin: 0;
            font-size: 0.85em;
            white-space: pre;
            overflow-x: auto;
            color: var(--code-color);
          }
          .loader-box .copy-hint {
            position: absolute;
            top: 0.5rem;
            right: 0.75rem;
            font-size: 0.75em;
            color: var(--code-color);
            opacity: 0.6;
          }
          .config-notice {
            position: fixed;
            bottom: 20px;
            right: 20px;
            background-color: var(--notice-bg);
            border: 1px solid var(--border-color);
            border-radius: 8px;
            padding: 12px 20px;
            box-shadow: 0 2px 10px rgba(0,0,0,0.1);
            font-size: 0.9em;
            color: var(--notice-text);
            z-index: 1000;
            display: flex;
            align-items: center;
            gap: 10px;
          }
          .config-notice .icon {
            color: var(--link-color);
            font-size: 1.2em;
          }
          .config-notice .close {
            margin-left: 10px;
            cursor: pointer;
            color: var(--code-color);
            font-size: 1.2em;
            padding: 0 5px;
          }
          .config-notice .close:hover {
            color: var(--text-color);
          }
          .target-panel {
            background-color: var(--code-bg);
            border-radius: 4px;
            padding: 0.75rem 1rem;
            margin-bottom: 1.5rem;
          }
          .target-panel select { font: inherit; max-width: 100%; }
${PANEL_CSS}        </style>
        <script>
          document.addEventListener('DOMContentLoaded', () => {
            document.querySelectorAll('.loader-box').forEach(box => {
              box.addEventListener('click', async () => {
                const code = box.querySelector('pre').textContent;
                try {
                  await navigator.clipboard.writeText(code);
                  box.classList.add('copied');
                  setTimeout(() => box.classList.remove('copied'), 1000);
                } catch (err) {
                  console.error('Failed to copy text: ', err);
                }
              });
            });

            const closeButton = document.querySelector('.config-notice .close');
            if (closeButton) {
              closeButton.addEventListener('click', () => {
                const notice = document.querySelector('.config-notice');
                if (notice) notice.style.display = 'none';
              });
            }
          });
        </script>
      </head>
      <body>
        ${targetPanelHtml(view)}
        ${config ? connectedPanelHtml(config) : configError ? "" : connectFormHtml()}

        ${
          loaderScript
            ? `<h2>Loader Script${hasConfig ? "" : " (local only)"}</h2>
        ${
          hasConfig
            ? `<p style="font-size:0.9em;color:var(--code-color)">Paste this into your Webflow site's <code>&lt;head&gt;</code> custom code. Loads from local dev server when on <code>.webflow.io</code> (desktop; <code>?local=1</code> to force it on touch devices like the iOS Simulator, <code>?local=0</code> to skip it), falls back to deployed. To share a branch preview on <code>.webflow.io</code>, add <code>?js=&lt;preview url&gt;</code> and/or <code>&amp;css=&lt;preview url&gt;</code> (only <code>https://*${escapeHtml(previewHostSuffix)}</code>); <code>?js=off</code> / <code>?css=off</code> clears it.</p>`
            : `<p style="font-size:0.9em;color:var(--code-color)">Paste this into your Webflow site's <code>&lt;head&gt;</code> custom code to start building. It only loads from this dev server, on <code>.webflow.io</code> on a desktop. Phones and your published domain get no JS or CSS from it. Before you publish, connect a host above and replace it with the loader this page shows then.</p>`
        }
        <div class="loader-box">
          <span class="copy-hint">click to copy</span>
          <pre>${escapeHtml(loaderScript)}</pre>
        </div>`
            : ""
        }

        <h2>JavaScript Files:</h2>
        <ul>${jsLinks}</ul>

        <h2>CSS Files:</h2>
        <ul>${cssLinks}</ul>
        
        ${mapLinks ? `<h3>Source Maps:</h3><ul>${mapLinks}</ul>` : ""}

        ${
          configError
            ? `<div class="config-notice"><span class="icon">&#9432;</span><span>${escapeHtml(configError)}</span><span class="close">&#10005;</span></div>`
            : ""
        }
      </body>
    </html>
  `;
}

export function generateResponse(
  filePath: string,
  outputs: BuildOutput[],
  view?: DevTargetView
) {
  // Ignore favicon requests
  if (filePath === "/favicon.ico") {
    return new Response(null, { status: 204 });
  }

  // Serve index page
  if (filePath === "/") {
    const html = generateIndexHtml(outputs, view);
    return new Response(html, {
      headers: { "Content-Type": "text/html" },
    });
  }

  // Serve files from dist
  const file = Bun.file(`dist${filePath}`);
  const contentType =
    {
      ".js": "application/javascript",
      ".css": "text/css",
      ".html": "text/html",
    }[filePath.match(/\.[^.]+$/)?.[0] || ""] || "text/plain";

  return new Response(file, {
    headers: {
      "Content-Type": contentType,
    },
  });
}
