import fs from "node:fs";
import path from "node:path";

type ViteWatcherEvent = "add" | "change" | "unlink";

export interface ViteWatcherHost {
  watcher?: {
    on?: (event: ViteWatcherEvent, listener: (file: string) => void) => unknown;
    off?: (event: ViteWatcherEvent, listener: (file: string) => void) => unknown;
  };
}

export interface CachedViteHtmlRenderer {
  render(_url: string): Promise<string>;
  dispose(): void;
}

const WATCHER_EVENTS: ViteWatcherEvent[] = ["add", "change", "unlink"];
const MAIN_ENTRY_TAG = '<script type="module" src="/src/main.tsx"></script>';

function normalizeBasePath(value: string | undefined) {
  if (!value || value === "/") return "/";
  return `/${value.replace(/^\/+|\/+$/g, "")}/`;
}

function withBasePath(basePath: string, resourcePath: string) {
  if (basePath === "/") return resourcePath;
  return `${basePath.replace(/\/$/, "")}${resourcePath}`;
}

function viteClientTag(basePath: string) {
  return `<script type="module" src="${withBasePath(basePath, "/@vite/client")}"></script>`;
}

function mainEntryTag(basePath: string) {
  return `<script type="module" src="${withBasePath(basePath, "/src/main.tsx")}"></script>`;
}

function reactRefreshPreamble(basePath: string) {
  return `<script type="module">
import { injectIntoGlobalHook } from "${withBasePath(basePath, "/@react-refresh")}";
injectIntoGlobalHook(window);
window.$RefreshReg$ = () => {};
window.$RefreshSig$ = () => (type) => type;
</script>`;
}

function injectViteDevPreamble(html: string, basePath: string): string {
  let injectedHtml = html;
  const refreshPath = withBasePath(basePath, "/@react-refresh");
  if (!injectedHtml.includes(`"${refreshPath}"`) && !injectedHtml.includes(`'${refreshPath}'`)) {
    injectedHtml = injectedHtml.includes("</head>")
      ? injectedHtml.replace("</head>", `    ${reactRefreshPreamble(basePath)}\n  </head>`)
      : `${reactRefreshPreamble(basePath)}\n${injectedHtml}`;
  }
  const nextViteClientTag = viteClientTag(basePath);
  if (injectedHtml.includes(nextViteClientTag)) return injectedHtml;
  if (injectedHtml.includes(MAIN_ENTRY_TAG)) {
    return injectedHtml.replace(MAIN_ENTRY_TAG, `${nextViteClientTag}\n    ${mainEntryTag(basePath)}`);
  }
  return injectedHtml.replace("</body>", `    ${nextViteClientTag}\n  </body>`);
}

export function createCachedViteHtmlRenderer(opts: {
  vite: ViteWatcherHost;
  uiRoot: string;
  basePath?: string;
  brandHtml?: (html: string) => string;
}): CachedViteHtmlRenderer {
  const uiRoot = path.resolve(opts.uiRoot);
  const templatePath = path.resolve(uiRoot, "index.html");
  const basePath = normalizeBasePath(opts.basePath);
  const brandHtml = opts.brandHtml ?? ((html: string) => html);
  let cachedHtml: string | null = null;

  function loadHtml(): string {
    if (cachedHtml === null) {
      const rawTemplate = fs.readFileSync(templatePath, "utf-8");
      cachedHtml = injectViteDevPreamble(brandHtml(rawTemplate), basePath);
    }
    return cachedHtml;
  }

  function invalidate(): void {
    cachedHtml = null;
  }

  function onWatchEvent(filePath: string): void {
    const resolvedPath = path.resolve(filePath);
    if (resolvedPath === templatePath) {
      invalidate();
    }
  }

  for (const eventName of WATCHER_EVENTS) {
    opts.vite.watcher?.on?.(eventName, onWatchEvent);
  }

  return {
    render(): Promise<string> {
      return Promise.resolve(loadHtml());
    },

    dispose(): void {
      for (const eventName of WATCHER_EVENTS) {
        opts.vite.watcher?.off?.(eventName, onWatchEvent);
      }
    },
  };
}
