<script setup lang="ts">
import type { NuxtError } from "#app";

const props = defineProps<{
  error: NuxtError;
}>();

const notFound = computed(() => props.error.statusCode === 404);

useSeoMeta({
  title: () => notFound.value ? "Page not found" : "Something went wrong",
});

useHead({
  htmlAttrs: {
    lang: "en"
  }
});

watchEffect(() => console.error(props.error));
</script>

<template>
  <UApp>
    <main class="flex min-h-svh flex-col items-center justify-center gap-8 bg-(--k-ground) px-6 text-center">
      <KronusMark />
      <div class="space-y-3">
        <h1 class="text-3xl font-semibold text-highlighted [font-stretch:118%]">
          {{ notFound ? "This page doesn't exist" : "Something went wrong" }}
        </h1>
        <p class="mx-auto max-w-md text-balance text-muted">
          {{ notFound
            ? "Check the link, or go back to your multisigs."
            : "Reload the page. If it happens again, the details are in the browser's console." }}
        </p>
      </div>
      <UButton label="Back to my multisigs" @click="clearError({ redirect: '/' })" />
    </main>
  </UApp>
</template>
