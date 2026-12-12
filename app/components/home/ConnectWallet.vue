<script setup lang="ts">
// Shown instead of the dashboard until a wallet is connected.
const { openModal } = useWalletConnection();
const programId = SQUADS_V4_PROGRAM_ID.toBase58();
</script>

<template>
  <main class="flex min-h-svh w-full flex-col items-center justify-center gap-9 bg-(--k-ground) px-6 py-16 text-center">
    <KeySeal :address="programId" :size="152" />
    <div class="space-y-3">
      <h1 class="text-4xl font-semibold text-highlighted [font-stretch:125%]">
        Kronus
      </h1>
      <p class="max-w-sm text-balance text-muted">
        Review, approve and run your team's multisig transactions on Sonic SVM.
      </p>
    </div>
    <UButton
      size="lg"
      icon="i-lucide-wallet"
      label="Connect wallet"
      @click="openModal()"
    />
    <WalletModal />
  </main>
</template>
