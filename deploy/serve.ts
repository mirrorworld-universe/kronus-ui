// Serves the generated app (`nuxt generate` writes it to .output/public) in the cluster: every file
// from memory, compressed once at start, the SPA fallback, and security headers whose CSP allows
// only this build's own inline scripts, hashed at start.
//
//   API_BASE=https://kronus-api.sonic.game bun deploy/serve.ts .output/public
//
// One image runs in staging and in production, so the API's address arrives when the server starts:
// Dockerfile.web builds with NUXT_PUBLIC_API_BASE set to the placeholder below, and the server
// writes API_BASE in its place before it hashes the inline scripts.
import { join } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

export const API_BASE_PLACEHOLDER = "__KRONUS_API_BASE__";

type Asset = {
  body: Uint8Array;
  type: string;
  etag: string;
  cache: string;
  br?: Uint8Array;
  gzip?: Uint8Array;
};

export type Site = { assets: Map<string, Asset>; scriptHashes: string[]; apiBase: string | null };

const COMPRESSIBLE = /^(text\/|application\/(javascript|json|manifest\+json|xml)|image\/svg\+xml)/;

const sha256 = (data: string | Uint8Array) => new Bun.CryptoHasher("sha256").update(data).digest("base64");

/** API_BASE as the app will use it: an absolute http(s) URL with no trailing slash, or "" for this origin. */
export function parseApiBase(value: string) {
  if (value === "") return "";
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`API_BASE is not a URL: ${value}`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error(`API_BASE must be http(s): ${value}`);
  if (url.search || url.hash || url.username || url.password) throw new Error(`API_BASE takes no query, fragment or credentials: ${value}`);
  return url.href.replace(/\/+$/, "");
}

/**
 * The bodies of the inline scripts a browser runs, import maps included. Data blocks such as
 * <script type="application/json"> never run, so the CSP doesn't need their hashes.
 */
export function inlineScripts(html: string) {
  const out: string[] = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = m[1] ?? "";
    if (/\ssrc\s*=/i.test(attrs)) continue;
    const type = /\stype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase() ?? "";
    if (["", "module", "importmap", "text/javascript", "application/javascript"].includes(type)) out.push(m[2] ?? "");
  }
  return out;
}

/** Reads every file under `root` into memory, with API_BASE written into the HTML. */
export async function loadSite(root: string, apiBaseEnv: string | undefined): Promise<Site> {
  const assets = new Map<string, Asset>();
  const hashes = new Set<string>();
  const htmlFiles: { rel: string; html: string }[] = [];
  const others: string[] = [];
  // Bun.Glob leaves out dotfiles, so nothing like a stray .env is ever served.
  for await (const rel of new Bun.Glob("**/*").scan({ cwd: root, onlyFiles: true })) {
    if (rel.endsWith(".html")) htmlFiles.push({ rel, html: await Bun.file(join(root, rel)).text() });
    else others.push(rel);
  }
  if (!htmlFiles.some(f => f.rel === "200.html")) throw new Error(`${root} has no 200.html; is it the output of nuxt generate?`);

  const needsApiBase = htmlFiles.some(f => f.html.includes(API_BASE_PLACEHOLDER));
  let apiBase: string | null = null;
  if (needsApiBase) {
    if (apiBaseEnv === undefined) throw new Error("API_BASE is not set, and the build expects it (see Dockerfile.web)");
    apiBase = parseApiBase(apiBaseEnv);
  }

  const add = (rel: string, body: Uint8Array, type: string) => {
    const compressible = COMPRESSIBLE.test(type) && body.length >= 1024;
    assets.set(rel, {
      body,
      type,
      etag: `W/"${sha256(body).slice(0, 27)}"`,
      // Nuxt names everything under _nuxt/ by its content hash, so those never change.
      cache: rel.startsWith("_nuxt/") ? "public, max-age=31536000, immutable" : rel.endsWith(".html") ? "no-cache" : "public, max-age=3600",
      ...(compressible && {
        br: brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }),
        gzip: gzipSync(body, { level: 9 }),
      }),
    });
  };

  for (const { rel, html } of htmlFiles) {
    const out = apiBase === null ? html : html.replaceAll(JSON.stringify(API_BASE_PLACEHOLDER), JSON.stringify(apiBase));
    if (out.includes(API_BASE_PLACEHOLDER)) throw new Error(`${rel}: the API_BASE placeholder is somewhere other than the runtime config`);
    for (const script of inlineScripts(out)) hashes.add(`'sha256-${sha256(script)}'`);
    add(rel, new TextEncoder().encode(out), "text/html;charset=utf-8");
  }
  for (const rel of others) {
    const file = Bun.file(join(root, rel));
    add(rel, new Uint8Array(await file.arrayBuffer()), file.type);
  }
  return { assets, scriptHashes: [...hashes].sort(), apiBase };
}

/** The Content-Security-Policy for a site: scripts only from this origin and the hashed inline ones. */
export function contentSecurityPolicy(site: Site) {
  // The app talks to the API, to the RPC nodes the API names for each chain, and reads token
  // metadata from wherever a mint's metadata points, so connections may go to any https or wss
  // address. Images may come from any https address for the same reason. A local API on plain
  // http (tests, development) is added by its origin.
  const connect = ["'self'", "https:", "wss:"];
  if (site.apiBase?.startsWith("http:")) connect.push(new URL(site.apiBase).origin);
  return [
    "default-src 'self'",
    `script-src 'self' ${site.scriptHashes.join(" ")}`.trim(),
    // Nuxt UI and the color-mode script set styles at runtime.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src ${connect.join(" ")}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

export function securityHeaders(site: Site): Record<string, string> {
  return {
    "content-security-policy": contentSecurityPolicy(site),
    "strict-transport-security": "max-age=31536000",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "cross-origin-opener-policy": "same-origin",
    "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
  };
}

/** The request handler: GET and HEAD only, files from memory, 200.html for app routes. */
export function createHandler(site: Site) {
  const security = securityHeaders(site);
  const plain = (status: number, text: string, extra: Record<string, string> = {}) =>
    new Response(text, { status, headers: { ...security, "content-type": "text/plain;charset=utf-8", "cache-control": "no-store", ...extra } });

  return (req: Request) => {
    if (req.method !== "GET" && req.method !== "HEAD") return plain(405, "method not allowed", { allow: "GET, HEAD" });
    const { pathname } = new URL(req.url);
    if (pathname === "/healthz") return plain(200, "ok");

    let rel: string;
    try {
      rel = decodeURIComponent(pathname).replace(/^\/+/, "");
    } catch {
      return plain(400, "bad path");
    }
    // Lookups go to the map only, never to the file system, so no path can leave the site.
    const dir = rel.replace(/\/+$/, "");
    const asset = site.assets.get(rel) ?? site.assets.get(dir ? `${dir}/index.html` : "index.html")
      // An app route (no file extension in its last segment) gets the app; a missing file is a 404.
      ?? (/\.[^/]*$/.test(dir) ? undefined : site.assets.get("200.html"));
    if (!asset) return plain(404, "not found");

    const headers: Record<string, string> = { ...security, "content-type": asset.type, "cache-control": asset.cache, "etag": asset.etag };
    if (asset.br) headers.vary = "accept-encoding";
    if (req.headers.get("if-none-match")?.split(",").some(t => t.trim() === asset.etag)) {
      return new Response(null, { status: 304, headers });
    }
    const accepted = req.headers.get("accept-encoding") ?? "";
    let body = asset.body;
    if (asset.br && /\bbr\b/.test(accepted)) {
      body = asset.br;
      headers["content-encoding"] = "br";
    } else if (asset.gzip && /\bgzip\b/.test(accepted)) {
      body = asset.gzip;
      headers["content-encoding"] = "gzip";
    }
    // For HEAD, Bun.serve sends this body's length and no body. A null body would say length 0.
    return new Response(body, { headers });
  };
}

if (import.meta.main) {
  const root = process.argv[2] ?? ".output/public";
  const t0 = performance.now();
  const site = await loadSite(root, process.env.API_BASE);
  const handler = createHandler(site);
  const server = Bun.serve({
    hostname: process.env.HOST ?? "0.0.0.0",
    port: Number(process.env.PORT ?? 8080),
    fetch: handler,
    error(e) {
      console.error(JSON.stringify({ level: "error", msg: "unhandled", error: String(e) }));
      return new Response("internal error", { status: 500 });
    },
  });
  const bytes = [...site.assets.values()].reduce((n, a) => n + a.body.length, 0);
  console.log(JSON.stringify({
    level: "info",
    msg: "web listening",
    port: server.port,
    files: site.assets.size,
    bytes,
    inlineScripts: site.scriptHashes.length,
    apiBase: site.apiBase,
    startMs: Math.round(performance.now() - t0),
  }));
  for (const sig of ["SIGTERM", "SIGINT"] as const) {
    process.on(sig, async () => {
      await server.stop();
      process.exit(0);
    });
  }
}
