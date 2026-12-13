import type { MaybeRefOrGetter, Ref } from "vue";
import type { Network } from "~/utils/constants";
import { keys } from "~/utils/state.keys";
import { loadTokenBalances, type FormattedTokenBalanceWithPrice } from "~/utils/token-balances";

export type AccountBalances = {
  tokens: FormattedTokenBalanceWithPrice[];
  /** True until this account's balances arrive. Show that, not "$0.00". */
  loading: boolean;
  failed: boolean;
};

type Entry = {
  data: Ref<FormattedTokenBalanceWithPrice[] | undefined>;
  status: Ref<string>;
};

/**
 * Fetches one account's balances under the key the account page and the send dialog read.
 * Every caller goes through here, so they all share one handler for that key.
 */
export function useAccountBalancesData(address: string, network: Network) {
  return useAsyncData(keys.tokenBalances(address, network), () => loadTokenBalances(address));
}

/**
 * Loads the balances of every account given, in parallel, and says per account whether they have
 * arrived. Totals and shares are only meaningful once `loading` is false.
 */
export function useVaultBalances(addresses: MaybeRefOrGetter<string[]>) {
  const nuxtApp = useNuxtApp();
  const { network } = useConnection();
  const entries = shallowReactive(new Map<string, Entry>());

  watch([() => toValue(addresses), network], ([list, net]) => {
    for (const address of list) {
      const key = keys.tokenBalances(address, net);
      if (entries.has(key)) continue;
      // runWithContext keeps Nuxt's context when the list grows after setup.
      nuxtApp.runWithContext(() => {
        const { data, status } = useAccountBalancesData(address, net);
        entries.set(key, { data, status });
      });
    }
  }, { immediate: true });

  const balances = computed<Record<string, AccountBalances>>(() => Object.fromEntries(
    toValue(addresses).map((address) => {
      const entry = entries.get(keys.tokenBalances(address, network.value));
      const status = entry?.status.value ?? "idle";
      return [address, {
        tokens: entry?.data.value ?? [],
        loading: status === "idle" || status === "pending",
        failed: status === "error",
      }];
    })
  ));

  const loading = computed(() => Object.values(balances.value).some(b => b.loading));
  const failed = computed(() => Object.values(balances.value).filter(b => b.failed).length);

  return { balances, loading, failed };
}
