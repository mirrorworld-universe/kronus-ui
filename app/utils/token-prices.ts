/**
 * USD prices for Sonic SVM tokens.
 *
 * Sega's price API, which the app used, stopped resolving in December 2026, and Sonic has no active
 * market left to price from. The tokens worth pricing are the ones Hyperlane bridges from Solana,
 * which are minted on Sonic only against the same token locked on Solana. Each is priced as its
 * Solana original: Jupiter's price API first, CoinGecko for anything Jupiter leaves out. Both answer
 * browsers without a key.
 *
 * Left without a price on purpose (the app shows them as unpriced, not as $0):
 * - native SOL: Solana's price isn't a reliable value for SOL held on Sonic, so balances show it in SOL.
 * - tokens that exist only on Sonic, such as sSONIC: no market left to price them.
 */

export interface BridgedToken {
  symbol: string;
  /** The Solana token Hyperlane locks to mint this one (hyperlane-registry, warp_routes/<symbol>/solanamainnet-sonicsvm-config.yaml). */
  solanaMint: string;
  /** CoinGecko's id for the same asset, for the fallback. */
  coingeckoId: string;
}

/** Sonic SVM mainnet mint → its Solana original. */
export const BRIDGED_FROM_SOLANA: Readonly<Record<string, BridgedToken>> = {
  mrujEYaN1oyQXDHeYNxBYpxWKVkQ2XsGxfznpifu4aL: { symbol: "SONIC", solanaMint: "SonicxvLud67EceaEzCLRnMTBqzYUUYNr93DBkBdDES", coingeckoId: "sonic-svm" },
  HbDgpvHVxeNSRCGEUFvapCYmtYfqxexWcCbxtYecruy8: { symbol: "USDC", solanaMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", coingeckoId: "usd-coin" },
  qPzdrTCvxK3bxoh2YoTZtDcGVgRUwm37aQcC3abFgBy: { symbol: "USDT", solanaMint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", coingeckoId: "tether" },
};

const JUPITER_PRICE_URL = "https://api.jup.ag/price/v3";
const COINGECKO_PRICE_URL = "https://api.coingecko.com/api/v3/simple/price";
const TIMEOUT_MS = 8_000;
/** All bridged tokens are priced in one request and reused for a minute (Jupiter allows 0.5 requests a second without a key). */
const TTL_MS = 60_000;

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

const defaultFetcher: Fetcher = (url, init) => fetch(url, init);

function positive(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

async function getJson(fetcher: Fetcher, url: string): Promise<unknown> {
  const response = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`);
  return response.json();
}

/** Prices of every bridged token, keyed by Sonic mint. A token missing from the result has no price from either source. */
export async function fetchBridgedPrices(fetcher: Fetcher = defaultFetcher): Promise<Record<string, number>> {
  const tokens = Object.entries(BRIDGED_FROM_SOLANA);
  const prices: Record<string, number> = {};
  try {
    const data = await getJson(fetcher, `${JUPITER_PRICE_URL}?ids=${tokens.map(([, t]) => t.solanaMint).join(",")}`) as
      Record<string, { usdPrice?: unknown } | null | undefined> | null;
    for (const [mint, t] of tokens) {
      const price = positive(data?.[t.solanaMint]?.usdPrice);
      if (price !== undefined) prices[mint] = price;
    }
  } catch (error) {
    console.warn("Jupiter prices unavailable", error);
  }

  const missing = tokens.filter(([mint]) => prices[mint] === undefined);
  if (missing.length === 0) return prices;
  try {
    const ids = [...new Set(missing.map(([, t]) => t.coingeckoId))];
    const data = await getJson(fetcher, `${COINGECKO_PRICE_URL}?ids=${ids.join(",")}&vs_currencies=usd`) as
      Record<string, { usd?: unknown } | null | undefined> | null;
    for (const [mint, t] of missing) {
      const price = positive(data?.[t.coingeckoId]?.usd);
      if (price !== undefined) prices[mint] = price;
    }
  } catch (error) {
    console.warn("CoinGecko prices unavailable", error);
  }
  return prices;
}

/**
 * A price lookup that shares one request between callers for `ttlMs`. Answers in the shape the old price
 * API used (mint → price as a string) and never throws: a mint without a price is left out.
 */
export function createPriceLookup(fetcher: Fetcher = defaultFetcher, ttlMs = TTL_MS) {
  let cached: { at: number; prices: Promise<Record<string, number>> } | undefined;
  return async (mints: string[], now = Date.now()): Promise<Record<string, string>> => {
    if (!mints.some(mint => mint in BRIDGED_FROM_SOLANA)) return {};
    if (!cached || now - cached.at >= ttlMs) cached = { at: now, prices: fetchBridgedPrices(fetcher) };
    const prices = await cached.prices;
    const out: Record<string, string> = {};
    for (const mint of mints) {
      const price = prices[mint];
      if (price !== undefined) out[mint] = String(price);
    }
    return out;
  };
}

/** USD prices for Sonic SVM mints, shared across the app. */
export const getSonicTokenPrices = createPriceLookup();
