import { describe, expect, test } from "bun:test";
import { homeDestination, pickHomeMultisig, readLastVault, rememberLastVault } from "../app/utils/home-route";

const multisig = (firstVault: string, openProposals = 0, transactionIndex = 0) => ({ firstVault, openProposals, transactionIndex });

// The API's order: an empty test multisig first, the busy team multisig further down.
const list = [multisig("vault-empty"), multisig("vault-small", 0, 3), multisig("vault-team", 8, 41), multisig("vault-pending", 2, 2)];

describe("pickHomeMultisig", () => {
  test("opens the multisig this wallet opened last", () => {
    expect(pickHomeMultisig(list, "vault-small")?.firstVault).toBe("vault-small");
  });

  test("ignores a remembered multisig the wallet is no longer a member of", () => {
    expect(pickHomeMultisig(list, "vault-gone")?.firstVault).toBe("vault-team");
  });

  test("otherwise opens the one with the most proposals waiting, not the API's first", () => {
    expect(pickHomeMultisig(list)?.firstVault).toBe("vault-team");
    expect(pickHomeMultisig(list, null)?.firstVault).toBe("vault-team");
  });

  test("breaks ties on waiting proposals by the most transactions, then keeps the API's order", () => {
    expect(pickHomeMultisig([multisig("a", 1, 5), multisig("b", 1, 9)])?.firstVault).toBe("b");
    expect(pickHomeMultisig([multisig("a"), multisig("b")])?.firstVault).toBe("a");
  });

  test("doesn't reorder the list it was given", () => {
    const copy = [...list];
    pickHomeMultisig(list);
    expect(list).toEqual(copy);
  });

  test("has nothing to open for a wallet with no multisigs", () => {
    expect(pickHomeMultisig([], "vault-team")).toBeUndefined();
  });
});

describe("homeDestination", () => {
  test("goes to the picked multisig's overview on the same network", () => {
    expect(homeDestination(list, "mainnet")).toBe("/squads/vault-team/home?network=mainnet");
    expect(homeDestination(list, "testnet", "vault-empty")).toBe("/squads/vault-empty/home?network=testnet");
  });

  test("goes to the create page when the wallet has no multisigs", () => {
    expect(homeDestination([], "mainnet")).toBe("/create?network=mainnet");
  });
});

describe("last opened multisig", () => {
  const memoryStorage = () => {
    const items = new Map<string, string>();
    return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) };
  };

  test("is remembered per network and wallet", () => {
    const storage = memoryStorage();
    rememberLastVault(storage, "mainnet", "wallet-1", "vault-team");
    expect(readLastVault(storage, "mainnet", "wallet-1")).toBe("vault-team");
    expect(readLastVault(storage, "testnet", "wallet-1")).toBeNull();
    expect(readLastVault(storage, "mainnet", "wallet-2")).toBeNull();
  });

  test("reads as none when storage is blocked or missing", () => {
    const blocked = {
      getItem: () => { throw new Error("SecurityError"); },
      setItem: () => { throw new Error("QuotaExceededError"); },
    };
    expect(() => rememberLastVault(blocked, "mainnet", "wallet-1", "vault-team")).not.toThrow();
    expect(readLastVault(blocked, "mainnet", "wallet-1")).toBeNull();
    expect(readLastVault(undefined, "mainnet", "wallet-1")).toBeNull();
  });
});
