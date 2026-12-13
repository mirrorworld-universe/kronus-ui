import { useWallet } from "solana-wallets-vue";

// A wallet the browser remembers reconnects a moment after the page loads, and an extension wallet can take
// a while to appear. This window starts when the app loads (not when a component mounts), so a wallet that
// was disconnected later doesn't read as reconnecting.
const reconnectWindowOpen = ref(true);
if (import.meta.client) setTimeout(() => (reconnectWindowOpen.value = false), 3000);

/** True while a remembered wallet is reconnecting, or may still, in the first few seconds after the page loads. */
export function useWalletReconnecting() {
  const { wallet, connecting, connected } = useWallet();
  return computed(() => !connected.value && (connecting.value || (!!wallet.value && reconnectWindowOpen.value)));
}
