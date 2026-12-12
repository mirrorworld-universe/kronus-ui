// Key seals: a small guilloché rosette drawn from a hash of a whole address.
//
// Address-poisoning wallets copy the first and last characters of an address the team uses, so a
// shortened address alone can't tell them apart. The seal is drawn from every character: the same
// key always gets the same seal, and a look-alike almost always gets a different colour and shape.
// It is a visual aid, not a check: anything that moves funds still compares the full address.

/** cyrb53 by bryc (github.com/bryc/code, public domain): a fast 53-bit string hash. Not cryptographic. */
export function cyrb53(text: string, seed = 0): number {
  let h1 = 0xDEADBEEF ^ seed;
  let h2 = 0x41C6CE57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** Eight ink hues, about 45° apart, so neighbouring seals rarely share a colour. */
export const SEAL_HUES = [168, 210, 250, 290, 330, 22, 62, 112] as const;
const DEPTHS = [0.14, 0.2, 0.26, 0.32] as const;
const PETALS = [3, 4, 5, 6, 7, 8] as const;

export interface SealSpec {
  hue: number;
  /** Waves around the outer band. */
  lobes: number;
  /** Interleaved strands in the band (large seals only). */
  strands: number;
  /** How deep the waves cut, as a share of the band's radius. */
  depth: number;
  /** Bumps on the inner flower. */
  petals: number;
  /** Rotation, in degrees. */
  turn: number;
}

const pick = (hash: number, divisor: number, size: number) => Math.floor(hash / divisor) % size;

export function sealSpec(address: string): SealSpec {
  const a = cyrb53(address, 1);
  const b = cyrb53(address, 2);
  return {
    hue: SEAL_HUES[pick(a, 1, SEAL_HUES.length)]!,
    lobes: 5 + pick(a, 8, 8),
    strands: 2 + pick(a, 64, 3),
    depth: DEPTHS[pick(a, 192, DEPTHS.length)]!,
    petals: PETALS[pick(a, 768, PETALS.length)]!,
    turn: pick(b, 1, 360),
  };
}

/** A closed polar curve r(θ) as SVG path data, centred on 0,0. */
function polarPath(radius: (theta: number) => number, samples: number, turn: number): string {
  const offset = (turn * Math.PI) / 180;
  let d = "";
  for (let i = 0; i < samples; i++) {
    const theta = (i / samples) * Math.PI * 2;
    const r = radius(theta);
    const x = r * Math.cos(theta + offset);
    const y = r * Math.sin(theta + offset);
    d += `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  return `${d}Z`;
}

export interface SealDrawing {
  hue: number;
  /** Path data in a viewBox of -50 -50 100 100. */
  paths: string[];
}

const cache = new Map<string, SealDrawing>();

/**
 * The seal's paths. "low" is for avatar sizes (one strand, bolder), "high" for large seals
 * (braided band plus a fine inner ring).
 */
export function drawSeal(address: string, detail: "low" | "high"): SealDrawing {
  const key = `${detail}:${address}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const spec = sealSpec(address);
  const band = 33;
  const amplitude = band * spec.depth;
  const ringSamples = spec.lobes * 18;
  const paths: string[] = [];

  const strands = detail === "high" ? spec.strands : 1;
  for (let j = 0; j < strands; j++) {
    const phase = (j * Math.PI * 2) / strands;
    paths.push(polarPath(t => band + amplitude * Math.sin(spec.lobes * t + phase), ringSamples, spec.turn));
  }

  const inner = detail === "high" ? 15 : 17;
  paths.push(polarPath(t => inner * (0.6 + 0.4 * Math.cos(spec.petals * t)), spec.petals * 18, spec.turn));

  if (detail === "high") {
    // A fine engraved ring just inside the edge (the band reaches at most 33 × 1.32 ≈ 43.6).
    paths.push(polarPath(t => 47 + 1.2 * Math.sin(spec.lobes * 3 * t), spec.lobes * 3 * 10, spec.turn));
  }

  const drawing = { hue: spec.hue, paths };
  cache.set(key, drawing);
  return drawing;
}
