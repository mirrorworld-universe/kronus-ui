import { describe, expect, test } from "bun:test";
import { BRIDGED_FROM_SOLANA, createPriceLookup, fetchBridgedPrices, type Fetcher } from "../app/utils/token-prices";

const entry = (symbol: string) => Object.entries(BRIDGED_FROM_SOLANA).find(([, t]) => t.symbol === symbol)!;
const [SONIC, sonic] = entry("SONIC");
const [USDC, usdc] = entry("USDC");
const [USDT, usdt] = entry("USDT");
const NATIVE_SOL = "So11111111111111111111111111111111111111112";
const SONIC_ONLY = "SonicNativeToken111111111111111111111111111";

type Answer = unknown | number | Error;
/** A fetcher that answers by host: a JSON body, an HTTP status, or a thrown error. */
function fake(answers: { jupiter?: Answer; coingecko?: Answer }) {
  const calls: string[] = [];
  const fetcher: Fetcher = async (url) => {
    calls.push(url);
    const host = new URL(url).host;
    const answer = host === "api.jup.ag" ? answers.jupiter : host === "api.coingecko.com" ? answers.coingecko : new Error(`unexpected ${host}`);
    if (answer instanceof Error) throw answer;
    if (typeof answer === "number") return new Response("{}", { status: answer });
    return Response.json(answer ?? {});
  };
  return { fetcher, calls };
}

const jupiterAll = {
  [sonic.solanaMint]: { usdPrice: 0.0165 },
  [usdc.solanaMint]: { usdPrice: 0.9999 },
  [usdt.solanaMint]: { usdPrice: 0.9994 },
};

describe("fetchBridgedPrices", () => {
  test("prices each bridged token as its Solana original, in one Jupiter request", async () => {
    const { fetcher, calls } = fake({ jupiter: jupiterAll });
    expect(await fetchBridgedPrices(fetcher)).toEqual({ [SONIC]: 0.0165, [USDC]: 0.9999, [USDT]: 0.9994 });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain(sonic.solanaMint);
  });

  test("asks CoinGecko only for the tokens Jupiter left out", async () => {
    const { fetcher, calls } = fake({
      jupiter: { [sonic.solanaMint]: { usdPrice: 0.0165 } },
      coingecko: { "usd-coin": { usd: 1 }, "tether": { usd: 0.999 } },
    });
    expect(await fetchBridgedPrices(fetcher)).toEqual({ [SONIC]: 0.0165, [USDC]: 1, [USDT]: 0.999 });
    expect(calls[1]).toContain("ids=usd-coin,tether&");
  });

  test("falls back to CoinGecko when Jupiter fails", async () => {
    const { fetcher } = fake({ jupiter: 429, coingecko: { "sonic-svm": { usd: 0.0167 }, "usd-coin": { usd: 1 }, "tether": { usd: 1 } } });
    expect(await fetchBridgedPrices(fetcher)).toEqual({ [SONIC]: 0.0167, [USDC]: 1, [USDT]: 1 });
  });

  test("returns no prices, without throwing, when both services fail", async () => {
    const { fetcher } = fake({ jupiter: new Error("offline"), coingecko: 500 });
    expect(await fetchBridgedPrices(fetcher)).toEqual({});
  });

  test("ignores prices that aren't positive numbers", async () => {
    const { fetcher } = fake({
      jupiter: { [sonic.solanaMint]: { usdPrice: "0.0165" }, [usdc.solanaMint]: { usdPrice: 0 }, [usdt.solanaMint]: null },
      coingecko: { "sonic-svm": { usd: -1 } },
    });
    expect(await fetchBridgedPrices(fetcher)).toEqual({});
  });
});

describe("createPriceLookup", () => {
  test("answers only the mints asked for, as strings; native SOL and Sonic-only tokens stay unpriced", async () => {
    const lookup = createPriceLookup(fake({ jupiter: jupiterAll }).fetcher);
    expect(await lookup([NATIVE_SOL, SONIC, SONIC_ONLY])).toEqual({ [SONIC]: "0.0165" });
  });

  test("makes no request when none of the mints is bridged", async () => {
    const { fetcher, calls } = fake({ jupiter: jupiterAll });
    expect(await createPriceLookup(fetcher)([NATIVE_SOL, SONIC_ONLY])).toEqual({});
    expect(calls).toHaveLength(0);
  });

  test("shares one request between callers for a minute", async () => {
    const { fetcher, calls } = fake({ jupiter: jupiterAll });
    const lookup = createPriceLookup(fetcher, 60_000);
    await Promise.all([lookup([SONIC], 0), lookup([USDC], 0), lookup([USDT], 30_000)]);
    expect(calls).toHaveLength(1);
    await lookup([SONIC], 60_000);
    expect(calls).toHaveLength(2);
  });
});

test("each Sonic token maps to its own Solana token and CoinGecko id", () => {
  const tokens = Object.values(BRIDGED_FROM_SOLANA);
  expect(new Set(tokens.map(t => t.solanaMint)).size).toBe(tokens.length);
  expect(new Set(tokens.map(t => t.coingeckoId)).size).toBe(tokens.length);
  expect(tokens.map(t => t.symbol).sort()).toEqual(["SONIC", "USDC", "USDT"]);
});
