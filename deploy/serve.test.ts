import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { API_BASE_PLACEHOLDER, contentSecurityPolicy, createHandler, inlineScripts, loadSite, parseApiBase } from "./serve";

const sha = (s: string) => `'sha256-${new Bun.CryptoHasher("sha256").update(s).digest("base64")}'`;

// The shape of a page from `nuxt generate` with ssr: false.
const IMPORT_MAP = `{"imports":{"#entry":"/_nuxt/entry.js"}}`;
const COLOR_MODE = `"use strict";(()=>{document.documentElement.classList.add("dark")})();`;
const config = (apiBase: string) => `window.__NUXT__={};window.__NUXT__.config={public:{apiBase:${JSON.stringify(apiBase)}},app:{baseURL:"/"}}`;
const page = (apiBase = API_BASE_PLACEHOLDER) =>
  `<!DOCTYPE html><html><head><script type="importmap">${IMPORT_MAP}</script>`
  + `<script type="module" src="/_nuxt/entry.js" crossorigin></script>`
  + `<script>${COLOR_MODE}</script></head><body><div id="__nuxt"></div>`
  + `<script>${config(apiBase)}</script>`
  + `<script type="application/json" data-nuxt-data="nuxt-app" id="__NUXT_DATA__">[{"serverRendered":1},false]</script></body></html>`;

let root: string;

async function site(files: Record<string, string>) {
  const dir = await mkdtemp(join(root, "site-"));
  for (const [rel, text] of Object.entries(files)) {
    await mkdir(join(dir, rel, ".."), { recursive: true });
    await writeFile(join(dir, rel), text);
  }
  return dir;
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "kronus-serve-"));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("parseApiBase", () => {
  test("accepts an http(s) URL and drops the trailing slash", () => {
    expect(parseApiBase("https://kronus-api.sonic.game/")).toBe("https://kronus-api.sonic.game");
    expect(parseApiBase("http://127.0.0.1:4000")).toBe("http://127.0.0.1:4000");
    expect(parseApiBase("")).toBe("");
  });
  test("refuses anything a page could be tricked with", () => {
    expect(() => parseApiBase("javascript:alert(1)")).toThrow();
    expect(() => parseApiBase("kronus-api.sonic.game")).toThrow();
    expect(() => parseApiBase("https://user:pw@kronus-api.sonic.game")).toThrow();
    expect(() => parseApiBase("https://kronus-api.sonic.game/?x=1")).toThrow();
  });
});

describe("inlineScripts", () => {
  test("returns the scripts a browser runs, import maps included, and skips data blocks and src scripts", () => {
    expect(inlineScripts(page("x"))).toEqual([IMPORT_MAP, COLOR_MODE, config("x")]);
  });
});

describe("loadSite", () => {
  test("writes API_BASE into the runtime config and hashes the inline scripts after that", async () => {
    const dir = await site({ "index.html": page(), "200.html": page(), "_nuxt/entry.js": "console.log(1)" });
    const s = await loadSite(dir, "https://kronus-api.sonic.game");
    const html = new TextDecoder().decode(s.assets.get("index.html")!.body);
    expect(html).toContain(`apiBase:"https://kronus-api.sonic.game"`);
    expect(html).not.toContain(API_BASE_PLACEHOLDER);
    expect(s.scriptHashes).toEqual([sha(IMPORT_MAP), sha(COLOR_MODE), sha(config("https://kronus-api.sonic.game"))].sort());
  });

  test("refuses to start without API_BASE when the build expects one, or with a bad one", async () => {
    const dir = await site({ "index.html": page(), "200.html": page() });
    await expect(loadSite(dir, undefined)).rejects.toThrow("API_BASE is not set");
    await expect(loadSite(dir, "javascript:alert(1)")).rejects.toThrow("http(s)");
  });

  test("needs no API_BASE for a build with a fixed address, and refuses a folder that isn't a build", async () => {
    const fixed = await site({ "200.html": page("https://kronus-api.sonic.game") });
    expect((await loadSite(fixed, undefined)).apiBase).toBeNull();
    const notABuild = await site({ "index.html": "<p>hi</p>" });
    await expect(loadSite(notABuild, undefined)).rejects.toThrow("200.html");
  });

  test("never loads dotfiles", async () => {
    const dir = await site({ "200.html": page("x"), ".env": "SECRET=1", "_nuxt/.hidden.js": "x" });
    const s = await loadSite(dir, undefined);
    expect([...s.assets.keys()].sort()).toEqual(["200.html"]);
  });
});

describe("handler", () => {
  let handler: ReturnType<typeof createHandler>;
  let get: (path: string, init?: RequestInit) => Response | Promise<Response>;
  const bigJs = `export const x = ${JSON.stringify("kronus ".repeat(1000))};`;

  beforeAll(async () => {
    const dir = await site({
      "index.html": page(),
      "200.html": page(),
      "create/index.html": page(),
      "_nuxt/entry.js": bigJs,
      "favicon.ico": "icon",
    });
    handler = createHandler(await loadSite(dir, "http://127.0.0.1:4000"));
    get = (path, init) => handler(new Request(`http://kronus.test${path}`, init));
  });

  test("serves the app with the security headers", async () => {
    const res = await get("/");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html;charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-cache");
    const csp = res.headers.get("content-security-policy")!;
    expect(csp).toContain(`script-src 'self' `);
    expect(csp).toContain(sha(IMPORT_MAP));
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("connect-src 'self' https: wss: http://127.0.0.1:4000");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(res.headers.get("strict-transport-security")).toBe("max-age=31536000");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  });

  test("gives app routes the app and missing files a 404", async () => {
    const route = await get("/squads/BnLQ/transactions");
    expect(route.status).toBe(200);
    expect(await route.text()).toContain("__nuxt");
    expect((await get("/create")).status).toBe(200);
    expect((await get("/_nuxt/missing.js")).status).toBe(404);
    expect((await get("/.env")).status).toBe(404);
    expect((await get("/%E0%A4%A")).status).toBe(400);
  });

  test("lets the content-hashed assets be cached for good, compressed", async () => {
    const res = await get("/_nuxt/entry.js", { headers: { "accept-encoding": "gzip, deflate, br" } });
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(res.headers.get("content-encoding")).toBe("br");
    expect(res.headers.get("vary")).toBe("accept-encoding");
    expect(brotliDecompressSync(new Uint8Array(await res.arrayBuffer())).toString()).toBe(bigJs);

    const gz = await get("/_nuxt/entry.js", { headers: { "accept-encoding": "gzip" } });
    expect(gz.headers.get("content-encoding")).toBe("gzip");
    expect(gunzipSync(new Uint8Array(await gz.arrayBuffer())).toString()).toBe(bigJs);

    const raw = await get("/_nuxt/entry.js");
    expect(raw.headers.get("content-encoding")).toBeNull();
    expect(await raw.text()).toBe(bigJs);
  });

  test("answers a matching ETag with 304", async () => {
    const etag = (await get("/favicon.ico")).headers.get("etag")!;
    const res = await get("/favicon.ico", { headers: { "if-none-match": etag } });
    expect(res.status).toBe(304);
  });

  test("answers /healthz and refuses other methods", async () => {
    const health = await get("/healthz");
    expect(health.status).toBe(200);
    expect(await health.text()).toBe("ok");
    const post = await get("/", { method: "POST" });
    expect(post.status).toBe(405);
    expect(post.headers.get("allow")).toBe("GET, HEAD");
  });

  test("answers HEAD, through Bun.serve, with the length GET would send and no body", async () => {
    const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: handler });
    try {
      const head = await fetch(`http://127.0.0.1:${server.port}/_nuxt/entry.js`, {
        method: "HEAD",
        headers: { "accept-encoding": "identity" },
      });
      expect(head.status).toBe(200);
      expect(head.headers.get("content-length")).toBe(String(bigJs.length));
      expect(await head.text()).toBe("");
    } finally {
      server.stop(true);
    }
  });
});

test("the policy carries no script hashes when a site has no inline scripts", async () => {
  const dir = await site({ "200.html": "<!DOCTYPE html><div id=__nuxt></div>" });
  expect(contentSecurityPolicy(await loadSite(dir, undefined))).toContain("script-src 'self'; ");
});
