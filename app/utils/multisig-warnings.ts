import type { IMultisig } from "~/types/squads";

/** "45 seconds", "30 minutes", "24 hours", "3 days". */
export function durationText(seconds: number) {
  const unit = (n: number, name: string) => `${n} ${name}${n === 1 ? "" : "s"}`;
  if (seconds < 90) return unit(Math.max(0, Math.round(seconds)), "second");
  if (seconds < 90 * 60) return unit(Math.round(seconds / 60), "minute");
  if (seconds < 48 * 3600) return unit(Math.round(seconds / 3600), "hour");
  return unit(Math.round(seconds / 86400), "day");
}

/** Plain-language versions of the backend's warning codes. */
export function multisigWarnings(multisig: IMultisig | null | undefined) {
  return (multisig?.warnings ?? []).map((code) => {
    if (code === "config-authority") {
      return {
        code,
        title: "One key can change this multisig without a vote",
        description: `Its config authority (${truncateMiddle(multisig!.configAuthority)}) can add or remove members and change the threshold on its own. Make the multisig autonomous so changes need the members' vote.`,
      };
    }
    if (code === "threshold-one") {
      return {
        code,
        title: "Any single member can approve",
        description: "The threshold is 1, so one member's key is enough to move funds.",
      };
    }
    return { code, title: code, description: "" };
  });
}
