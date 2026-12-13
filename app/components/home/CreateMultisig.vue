<script setup lang="ts">
import * as multisig from "@sqds/multisig";
import { ref, computed, watch, reactive } from "vue";
import type { FormErrorEvent, FormSubmitEvent, StepperItem } from "@nuxt/ui";
import { z } from "zod";
import { PublicKey } from "@solana/web3.js";
import { useWallet } from "solana-wallets-vue";
import { types } from "@sqds/multisig";
import { useWalletConnection } from "~/composables/useWalletConnection";
import { useConnection } from "~/composables/useConnection";
import { NETWORK_OPTIONS } from "~/utils/constants";
import { solanaPublicKey } from "~/utils/schemas";

const { walletAddress } = useWalletConnection();
const { network, setNetwork } = useConnection();
const networkOptions = ref(NETWORK_OPTIONS);
const wallet = useWallet();

const items: StepperItem[] = [
  { value: "details", title: "Name", description: "What members will call it" },
  { value: "members", title: "Members", description: "Who signs, and how many must agree" },
  { value: "review", title: "Review", description: "Check, then create it" }
] as const;

type StepperValue = "details" | "members" | "review";
const STEP_ORDER: StepperValue[] = ["details", "members", "review"];
const activeStep = ref<StepperValue>("details");

const toast = useToast();

const MAX_MEMBERS = 10;

const multisigSchema = z.object({
  name: z.string().trim().min(1, "Give the multisig a name").max(32, "Use at most 32 characters"),
  description: z.string().max(64, "Use at most 64 characters").optional(),
  members: z.array(z.object({
    address: solanaPublicKey,
    label: z.string().max(32, "Use at most 32 characters").optional(),
  }))
    .min(1, "Add at least one member")
    .max(MAX_MEMBERS, `Add at most ${MAX_MEMBERS} members`)
    .refine(list => new Set(list.map(m => m.address.trim())).size === list.length, "Each member can only be added once"),
  threshold: z.number().int().min(1, "At least one approval is needed"),
}).refine(data => data.threshold <= data.members.length, {
  error: "The threshold can't be higher than the number of members",
  path: ["threshold"],
});

type FormValues = z.input<typeof multisigSchema>;
type Member = FormValues["members"][number];

const state = reactive<FormValues>({
  name: "",
  description: "",
  members: [{ address: walletAddress.value || "", label: "" }],
  threshold: 1,
});

const form = useTemplateRef("form");
const router = useRouter();
const route = useRoute();

// Watch for network changes and update the connection manager
watch(network, (newNetwork) => {
  if (newNetwork) {
    setNetwork(newNetwork);
    router.push(`${route.path}?network=${newNetwork}`);
  }
});

/** The form fields each step owns, checked before moving past that step. */
function fieldsOf(step: StepperValue): string[] {
  if (step === "details") return ["name", "description"];
  if (step === "members") {
    return ["members", "threshold", ...state.members.flatMap((_, i) => [`members.${i}.address`, `members.${i}.label`])];
  }
  return [];
}

async function goToStep(step: StepperValue) {
  const from = STEP_ORDER.indexOf(activeStep.value);
  const to = STEP_ORDER.indexOf(step);
  // Going back needs no checks; going forward checks every step being passed.
  if (to > from) {
    const names = STEP_ORDER.slice(from, to).flatMap(fieldsOf);
    const valid = await form.value?.validate({ name: names as never, silent: true });
    if (valid === false) return;
  }
  activeStep.value = step;
}

// A failed submit goes back to the first step with an error.
function onError(event: FormErrorEvent) {
  const first = event.errors[0]?.name ?? "";
  activeStep.value = first.startsWith("members") || first === "threshold" ? "members" : "details";
}

const isLoading = ref(false);
async function onSubmit(event: FormSubmitEvent<z.output<typeof multisigSchema>>) {
  const values = event.data;
  try {
    isLoading.value = true;

    const { signature, multisigAddress, labelError } = await createMultisig(
      wallet,
      wallet.publicKey.value!,
      // No config authority: changing members, threshold or time lock needs the multisig's own vote.
      // (With one, that single key could rewrite the multisig without any vote.)
      null,
      // No timelock
      0,
      values.members.map(mem => ({
        key: new PublicKey(mem.address),
        permissions: types.Permissions.all()
      })),
      values.threshold,
      // Rent collector: the multisig's main account
      null,
      values.name,
      values.description ?? "",
      `Create multisig for ${wallet.publicKey.value?.toBase58()} at ${Date.now()}`
    );

    console.log("Created multisig at address", multisigAddress, "in", signature);
    if (labelError) {
      toast.add({
        title: "Multisig created; its name wasn't saved",
        description: `${labelError}. A member can set the name later.`,
        color: "warning"
      });
    }

    emit("created");
    emitter.emit("multisigs:refresh");

    const [firstVaultPublicKey] = multisig.getVaultPda({
      index: 0,
      multisigPda: new PublicKey(multisigAddress),
      programId: SQUADS_V4_PROGRAM_ID,
    });

    router.push(`/squads/${firstVaultPublicKey.toBase58()}/home?network=${network.value}`);

    toast.add({
      title: "Multisig created",
      description: `Its address is ${multisigAddress}.`,
      actions: [{
        icon: "i-lucide-link",
        label: "View transaction",
        color: "neutral",
        variant: "outline",
        onClick: (e) => {
          e?.stopPropagation();
          window.open(explorerUrl("tx", signature));
        }
      }]
    });
  } catch (error) {
    console.error("Error creating the multisig:", error);
  } finally {
    isLoading.value = false;
  }
}

/** Distinct valid addresses entered so far: the most approvals the threshold can ask for. */
const validMemberCount = computed(() => new Set(
  state.members
    .map(member => member.address.trim())
    .filter(address => solanaPublicKey.safeParse(address).success)
).size);

watch(validMemberCount, (count) => {
  if (state.threshold > count) state.threshold = Math.max(1, count);
});

const removeMember = (index: number) => {
  // The connected wallet stays a member: it pays for and signs the creation.
  if (state.members.length <= 1 || state.members[index]?.address === walletAddress.value) return;
  state.members.splice(index, 1);
};

const addMember = () => {
  if (state.members.length < MAX_MEMBERS) state.members.push({ address: "", label: "" } satisfies Member);
};

const emit = defineEmits(["cancel", "created"]);
</script>

<template>
  <UForm
    ref="form"
    :schema="multisigSchema"
    :state="state"
    class="mx-auto w-full max-w-2xl px-1 pt-2 pb-16"
    @submit="onSubmit"
    @error="onError"
  >
    <UStepper
      v-model="activeStep"
      :items="items"
      size="sm"
      class="w-full"
      :ui="{ content: 'pt-10' }"
    >
      <template #content="{ item }">
        <!-- Name -->
        <section v-if="item.value === 'details'" class="space-y-6">
          <header class="space-y-2">
            <h2 class="text-2xl font-semibold text-highlighted [font-stretch:112.5%]">
              Create a multisig
            </h2>
            <p class="text-muted">
              A shared account that moves funds only when enough members approve. You can rename it later.
            </p>
          </header>

          <div class="space-y-5 rounded-lg bg-default p-5 ring ring-default">
            <UFormField name="name" label="Name" required>
              <UInput
                v-model="state.name"
                name="name"
                class="w-full"
                size="lg"
                placeholder="Treasury"
              />
            </UFormField>
            <UFormField name="description" label="Description" hint="Optional, up to 64 characters">
              <UInput
                v-model="state.description"
                name="description"
                class="w-full"
                placeholder="Pays for operations and payroll"
              />
            </UFormField>
            <UFormField label="Network">
              <USelect
                v-model="network"
                :items="networkOptions.map(option => ({ label: `Sonic ${option.value}`, value: option.value }))"
                value-key="value"
                class="w-full"
              />
            </UFormField>
          </div>

          <div class="flex items-center justify-between gap-4">
            <NuxtLink to="/import" class="text-sm text-muted underline decoration-dotted underline-offset-3 hover:text-highlighted">
              Already have a multisig? Import it
            </NuxtLink>
            <div class="flex gap-2">
              <UButton
                label="Cancel"
                color="neutral"
                variant="ghost"
                @click="emit('cancel')"
              />
              <UButton label="Next" trailing-icon="i-lucide-arrow-right" @click="goToStep('members')" />
            </div>
          </div>
        </section>

        <!-- Members and threshold -->
        <section v-if="item.value === 'members'" class="space-y-6">
          <header class="space-y-2">
            <h2 class="text-2xl font-semibold text-highlighted [font-stretch:112.5%]">
              Members and approvals
            </h2>
            <p class="text-muted">
              Add the wallets that will sign, then choose how many of them must approve each transaction.
            </p>
          </header>

          <div class="space-y-4 rounded-lg bg-default p-5 ring ring-default">
            <ul class="space-y-3">
              <li v-for="(member, index) in state.members" :key="index" class="flex items-start gap-3">
                <span class="mt-1.5 flex size-7 shrink-0 items-center justify-center">
                  <KeySeal v-if="isBase58Address(member.address.trim())" :address="member.address.trim()" :size="26" />
                  <span v-else class="size-6 rounded-full border border-dashed border-accented" />
                </span>
                <UFormField :name="`members.${index}.address`" class="min-w-0 flex-1">
                  <UInput
                    v-model="member.address"
                    placeholder="Wallet address"
                    class="w-full"
                    :ui="{ base: 'key-text' }"
                    :disabled="index === 0 && member.address === walletAddress"
                  />
                </UFormField>
                <UFormField :name="`members.${index}.label`" class="w-36">
                  <UInput v-model="member.label" placeholder="Label" class="w-full" />
                </UFormField>
                <UButton
                  v-if="!(index === 0 && member.address === walletAddress)"
                  class="mt-0.5"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-x"
                  :aria-label="`Remove member ${index + 1}`"
                  @click="removeMember(index)"
                />
                <UBadge
                  v-else
                  label="You"
                  color="primary"
                  variant="subtle"
                  class="mt-2"
                />
              </li>
            </ul>
            <UFormField name="members" />

            <div class="flex flex-wrap items-center justify-between gap-3">
              <UButton
                label="Add member"
                icon="i-lucide-plus"
                color="neutral"
                variant="outline"
                size="sm"
                :disabled="state.members.length >= MAX_MEMBERS"
                @click="addMember"
              />
              <p class="text-xs text-muted">
                Add only wallets that can sign. Exchange deposit addresses can't.
              </p>
            </div>
          </div>

          <div class="space-y-4 rounded-lg bg-default p-5 ring ring-default">
            <div class="flex flex-wrap items-end justify-between gap-4">
              <div class="space-y-1">
                <h3 class="font-medium text-highlighted">
                  Approvals needed
                </h3>
                <p class="text-sm text-muted">
                  <span class="figures">{{ state.threshold }}</span> of <span class="figures">{{ Math.max(1, validMemberCount) }}</span> members must approve before a transaction can run.
                </p>
              </div>
              <QuorumMeter
                :approved="0"
                :threshold="state.threshold"
                :voters="Math.max(1, validMemberCount)"
                bare
              />
            </div>
            <UFormField name="threshold">
              <USlider
                v-model="state.threshold"
                :min="1"
                :max="Math.max(1, validMemberCount)"
                :default-value="1"
                size="sm"
                aria-label="Approvals needed"
              />
            </UFormField>
            <p v-if="state.threshold === 1 && validMemberCount > 1" class="flex items-center gap-2 text-sm text-warning">
              <UIcon name="i-lucide-triangle-alert" class="size-4 shrink-0" />
              With 1 approval, any single member can move the funds.
            </p>
          </div>

          <div class="flex justify-between">
            <UButton
              label="Back"
              color="neutral"
              variant="ghost"
              icon="i-lucide-arrow-left"
              @click="goToStep('details')"
            />
            <UButton label="Next" trailing-icon="i-lucide-arrow-right" @click="goToStep('review')" />
          </div>
        </section>

        <!-- Review -->
        <section v-if="item.value === 'review'" class="space-y-6">
          <header class="space-y-2">
            <h2 class="text-2xl font-semibold text-highlighted [font-stretch:112.5%]">
              Check and create
            </h2>
            <p class="text-muted">
              Your wallet will ask you to sign one transaction that creates the multisig on Sonic {{ network }}.
            </p>
          </header>

          <dl class="divide-y divide-default rounded-lg bg-default text-sm ring ring-default">
            <div class="grid gap-1 px-5 py-4 sm:grid-cols-[10rem_1fr]">
              <dt class="text-muted">
                Name
              </dt>
              <dd class="font-medium text-highlighted">
                {{ state.name }}
                <span v-if="state.description" class="block font-normal text-muted">{{ state.description }}</span>
              </dd>
            </div>
            <div class="grid gap-2 px-5 py-4 sm:grid-cols-[10rem_1fr]">
              <dt class="text-muted">
                Members
              </dt>
              <dd>
                <ul class="space-y-2">
                  <li v-for="(member, index) in state.members" :key="index" class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <AddressLabel
                      v-if="isBase58Address(member.address.trim())"
                      :address="member.address.trim()"
                      format="full"
                      :seal="18"
                    />
                    <span v-if="member.label" class="text-muted">{{ member.label }}</span>
                    <UBadge
                      v-if="member.address === walletAddress"
                      label="You"
                      color="primary"
                      variant="subtle"
                      size="sm"
                    />
                  </li>
                </ul>
              </dd>
            </div>
            <div class="grid gap-2 px-5 py-4 sm:grid-cols-[10rem_1fr]">
              <dt class="text-muted">
                Approvals
              </dt>
              <dd class="flex items-center gap-3">
                <span class="figures font-medium text-highlighted">{{ state.threshold }} of {{ validMemberCount }}</span>
                <QuorumMeter
                  :approved="0"
                  :threshold="state.threshold"
                  :voters="Math.max(1, validMemberCount)"
                  bare
                />
              </dd>
            </div>
            <div class="grid gap-1 px-5 py-4 sm:grid-cols-[10rem_1fr]">
              <dt class="text-muted">
                Cost
              </dt>
              <dd>
                <span class="figures font-medium text-highlighted">About 0.053 SOL</span>
                <span class="block text-muted">
                  A one-time platform fee of 0.05 SOL, 0.001 SOL deposited in the multisig, and about 0.002 SOL of rent for its accounts.
                </span>
              </dd>
            </div>
          </dl>

          <div class="flex justify-between">
            <UButton
              label="Back"
              color="neutral"
              variant="ghost"
              icon="i-lucide-arrow-left"
              @click="goToStep('members')"
            />
            <UButton type="submit" label="Create multisig" :loading="isLoading" />
          </div>
        </section>
      </template>
    </UStepper>
  </UForm>
</template>
