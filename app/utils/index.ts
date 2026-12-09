export function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function randomFrom<T>(array: T[]): T {
  return array[Math.floor(Math.random() * array.length)]!;
}

/**
 * Calculates the weight of each object's numeric property as a percentage of the total sum
 * @param objects Array of objects
 * @param key The key of the numeric property to use for weight calculation
 * @returns The same array with an added weight property for each object
 */
export function calculateWeights<T extends object, K extends keyof T>(
  objects: T[],
  key: K
): (T & { weight: number })[] {
  // Type guard to ensure the key points to a numeric property
  if (objects.length > 0 && typeof objects[0]?.[key] !== "number") {
    throw new Error(`Property ${String(key)} must be of type number`);
  }

  // Calculate the total sum of all values for the specified key
  const totalSum = objects.reduce((sum, obj) => sum + (obj[key] as unknown as number), 0);

  // If totalSum is 0, assign equal weights to avoid division by zero
  if (totalSum === 0) {
    return objects.map(obj => ({
      ...obj,
      weight: 1 / objects.length
    }));
  }

  // Calculate the weight of each object as a percentage of the total
  return objects.map(obj => ({
    ...obj,
    weight: (obj[key] as unknown as number) / totalSum
  }));
}

export const percentageFormatter = new Intl.NumberFormat("en-US", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1
});

export const usdAmountFormatter = Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  currencySign: "standard",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// Balances, to 4 decimals like an account's total. More digits wouldn't be exact: a SOL balance
// arrives from the RPC as a float.
export const tokenAmountFormatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });

/**
 * A decimal amount as integer base units (lamports, token units), without floating-point error:
 * 0.1 SOL is exactly 100000000n. Throws when the amount has more decimals than the token.
 */
export function toBaseUnits(amount: number | string, decimals: number): bigint {
  const value = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(value) || value <= 0) throw new Error("Enter an amount above zero.");
  // String(n) is the shortest exact decimal for n; very large or small numbers use exponent form.
  let text = typeof amount === "string" ? amount.trim() : String(amount);
  if (/e/i.test(text)) text = value.toFixed(Math.min(decimals, 100));
  const [whole = "0", fraction = ""] = text.split(".");
  if (!/^\d+$/.test(whole) || !/^\d*$/.test(fraction)) throw new Error("Enter a plain decimal amount.");
  if (fraction.replace(/0+$/, "").length > decimals) throw new Error(`This token has ${decimals} decimal places; the amount has more.`);
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, "0").slice(0, decimals) || "0");
}

export function range(start: number, end: number): number[] {
  const result: number[] = [];
  for (let i = start; i <= end; i++) {
    result.push(i);
  }
  return result;
}
