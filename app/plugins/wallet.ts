import { Buffer } from "buffer";
import SolanaWallets from "solana-wallets-vue";
import "solana-wallets-vue/styles.css";
import { NightlyWalletAdapter } from "@solana/wallet-adapter-nightly";

// Wallet adapters and @solana/web3.js expect Node's Buffer as a global in the browser.
(globalThis as typeof globalThis & { Buffer?: typeof Buffer }).Buffer ??= Buffer;

// solana-wallets-vue finds every installed wallet that follows the Wallet Standard, which current
// Backpack and Nightly both do, and then uses that instead of the adapter below. These adapters are
// for when the wallet isn't installed: the wallet dialog still lists it, and picking it opens the
// wallet's website. (Don't bring back @solana/wallet-adapter-wallets for one wallet: it bundles
// 36 adapters and their hardware-wallet and WalletConnect libraries.)
const walletOptions = {
  wallets: [
    new BackpackWalletAdapter(),
    new NightlyWalletAdapter(),
  ],
  autoConnect: true,
};

export default defineNuxtPlugin(async (nuxtApp) => {
  if (import.meta.dev) {
    // ?watch=<address>: view the app as that wallet, read-only (see app/dev/watch-wallet.ts).
    const { WatchOnlyWalletAdapter } = await import("~/dev/watch-wallet");
    WatchOnlyWalletAdapter.selectFromUrl();
    walletOptions.wallets.push(new WatchOnlyWalletAdapter() as any);
  }
  nuxtApp.vueApp.use(SolanaWallets, walletOptions);
});
