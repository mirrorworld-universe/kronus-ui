import { describe, expect, test } from "bun:test";
import { cyrb53, drawSeal, SEAL_HUES, sealSpec } from "../app/utils/key-seal";

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** A deterministic pseudo-random base58 string (no real addresses in tests). */
function fakeAddress(seed: number, prefix = "", suffix = "", length = 44) {
  let out = prefix;
  let state = seed;
  while (out.length < length - suffix.length) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    out += BASE58[state % BASE58.length];
  }
  return out + suffix;
}

describe("key seals", () => {
  test("the same address always gets the same seal", () => {
    const address = fakeAddress(7);
    expect(sealSpec(address)).toEqual(sealSpec(address));
    expect(drawSeal(address, "high")).toEqual(drawSeal(address, "high"));
    expect(cyrb53(address)).toBe(cyrb53(address));
  });

  test("look-alikes with the same first and last characters get different seals", () => {
    let same = 0;
    const pairs = 2000;
    for (let i = 0; i < pairs; i++) {
      const a = sealSpec(fakeAddress(i * 2 + 1, "Kron", "Seal"));
      const b = sealSpec(fakeAddress(i * 2 + 2, "Kron", "Seal"));
      if (a.hue === b.hue && a.lobes === b.lobes && a.petals === b.petals) same++;
    }
    // 8 hues × 8 lobe counts × 6 petal counts: about 1 pair in 384 matches by chance.
    expect(same / pairs).toBeLessThan(0.01);
  });

  test("all hues and shapes are used", () => {
    const hues = new Set<number>();
    const lobes = new Set<number>();
    for (let i = 0; i < 500; i++) {
      const spec = sealSpec(fakeAddress(i + 100));
      hues.add(spec.hue);
      lobes.add(spec.lobes);
    }
    expect(hues.size).toBe(SEAL_HUES.length);
    expect([...lobes].sort((x, y) => x - y)).toEqual([5, 6, 7, 8, 9, 10, 11, 12]);
  });

  test("every point stays inside the -50…50 viewBox", () => {
    for (let i = 0; i < 300; i++) {
      for (const detail of ["low", "high"] as const) {
        for (const d of drawSeal(fakeAddress(i + 900), detail).paths) {
          const numbers = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
          expect(Math.max(...numbers.map(Math.abs))).toBeLessThanOrEqual(50);
        }
      }
    }
  });
});
