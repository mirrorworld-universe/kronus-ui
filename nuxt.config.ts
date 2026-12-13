import { createRequire } from "node:module";
import { dirname } from "node:path";
import type { Plugin } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";

const requireFromHere = createRequire(import.meta.url);

// solana-wallets-vue's stylesheet imports DM Sans from Google Fonts. The web server's CSP refuses
// it (and it would tell Google about every visitor), so drop the import and give the wallet modal
// the app's own self-hosted font.
const WALLET_FONT = `'DM Sans', 'Roboto', 'Helvetica Neue', Helvetica, Arial, sans-serif`;
const walletStylesWithoutGoogleFonts: Plugin = {
  name: "kronus:wallet-styles-without-google-fonts",
  enforce: "pre",
  transform(code, id) {
    if (!id.includes("solana-wallets-vue/styles.css")) return;
    const out = code
      .replace(/@import url\(['"]?https:\/\/fonts\.googleapis\.com\/[^)]*\);?/g, "")
      .replaceAll(WALLET_FONT, "var(--font-sans)");
    if (/googleapis|DM Sans/.test(out)) this.warn("solana-wallets-vue's styles changed: check its fonts");
    return { code: out, map: null };
  },
};

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: [
    "@nuxt/eslint",
    "@nuxt/ui",
    "@vueuse/nuxt",
    "@nuxt/icon",
  ],
  ssr: false,

  devtools: {
    enabled: true,
  },

  // Archivo (interface, with its width axis) and Atkinson Hyperlegible Mono (addresses), bundled
  // from npm: the web server's CSP allows no font CDN.
  css: [
    "@fontsource-variable/archivo/wdth.css",
    "@fontsource-variable/atkinson-hyperlegible-mono/wght.css",
    "~/assets/css/main.css",
  ],

  ui: {
    // The typefaces ship with the app (see css below), so @nuxt/fonts has nothing to fetch.
    fonts: false,
  },

  alias: {
    // @solana/web3.js imports this folder (jayson has no package exports). An absolute path keeps
    // Vite resolving it and lets Nuxt write a valid tsconfig path (a bare one needs baseUrl).
    "jayson/lib/client/browser": dirname(requireFromHere.resolve("jayson/lib/client/browser")),
  },

  ...(process.env.NODE_ENV === "production" && {
    build: {
      transpile: ["rpc-websockets", "@solana/web3.js", "jayson", "bn.js"],
    },
  }),

  runtimeConfig: {
    public: {
      // kronus-backend, the Squads indexer and API. Empty = same origin (the API served under /v1).
      // Fixed when building (NUXT_PUBLIC_API_BASE), except in the web image (Dockerfile.web): that
      // builds with a placeholder, which deploy/serve.ts replaces with API_BASE when it starts.
      apiBase: process.env.NUXT_PUBLIC_API_BASE ?? "http://localhost:4000",
    },
  },

  sourcemap: {
    server: true,
    // Dev only: in a production build they'd publish the app's full source (13 MB) next to it.
    client: process.env.NODE_ENV !== "production",
  },

  experimental: {
    clientNodeCompat: true,
    inlineRouteRules: true,
  },

  compatibilityDate: "2024-07-11",

  nitro: {
    replace: {
      "import 'jayson/lib/client/browser';":
        "import 'jayson/lib/client/browser/index.js';",
    },
    rollupConfig: {
      external: [
        "borsh",
        "util",
        "secp256k1",
        "@solana/web3.js",
        "@solana/wallet-adapter-phantom",
        "@solana/wallet-adapter-base",
        "jayson",
      ],
    },
  },

  vite: {
    build: {
      target: "esnext",
    },
    optimizeDeps: {
      include: [
        "buffer",
        // Found only at runtime otherwise (useProposeTransaction); the re-bundle that follows reloads
        // the page and trips the dev overlay ("reading 'hot'").
        "vite-plugin-node-polyfills/shims/buffer",
        // The assistant panel's chat packages: pre-bundled so the first visit doesn't reload the page.
        "@ai-sdk/vue",
        "ai",
        ...(process.env.NODE_ENV === "production" ? [] : ["rpc-websockets"]),
      ],
      ...(process.env.NODE_ENV === "production" && {
        exclude: ["rpc-websockets"],
      }),
    },
    plugins: [
      walletStylesWithoutGoogleFonts,
      nodePolyfills({
        include: ["stream", "crypto", "zlib", "vm", "events"],
      }),
    ],
    define: {
      "process.env.BROWSER": true,
    },
  },

  eslint: {
    config: {
      stylistic: {
        commaDangle: "only-multiline",
        braceStyle: "1tbs",
        quotes: "double",
        semi: true,
        indent: 2,
      },
    },
  },

  icon: {
    // Every icon ships in the app bundle (lucide, plus the GitHub mark); nothing is fetched from
    // the public Iconify API at runtime.
    provider: "none",
    fallbackToApi: false,
    clientBundle: {
      scan: { globInclude: ["app/**/*.{vue,ts}"] },
      sizeLimitKb: 256,
    },
  },
});
