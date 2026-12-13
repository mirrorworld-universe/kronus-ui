<template>
  <div class="mx-auto flex max-w-md flex-col items-center gap-6 py-16 text-center">
    <UIcon name="i-lucide-search-x" class="size-10 text-dimmed" />
    <div class="space-y-2">
      <h2 class="text-2xl font-semibold text-highlighted [font-stretch:112.5%]">
        Multisig not found
      </h2>
      <p class="text-balance text-muted">
        Check the address and the network. Only multisigs your connected wallet is a member of show up here.
      </p>
    </div>
    <div class="flex flex-col gap-2 sm:flex-row">
      <UButton to="/" label="Back to my multisigs" />
      <UButton
        to="/create"
        label="Create a multisig"
        color="neutral"
        variant="outline"
      />
    </div>
  </div>
</template>
