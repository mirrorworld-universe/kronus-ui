<script setup lang="ts">
import type { ApiInstruction, ApiTransaction } from "~/utils/backend";
import type { IMultisig, IVault } from "~/types/squads";

// A transaction's expanded row: what it does, as the index decoded the on-chain message, and who has
// voted. The memo and the note are text someone wrote, so they're shown as claims to check against
// the instructions, never as a description of them.
const props = defineProps<{ backend: ApiTransaction; multisigAddress: string }>();

const route = useRoute();
const { network } = useConnection();
const { walletAddress } = useWalletConnection();

const multisig = computed(() => useNuxtData<IMultisig>(keys.multisig(String(route.params.genesis_vault), network.value)).data.value);
const vaults = computed(() => useNuxtData<IVault[]>(keys.vaults(props.multisigAddress, network.value)).data.value ?? []);

const tx = computed(() => props.backend.transaction);
const proposal = computed(() => props.backend.proposal);
const instructions = computed<ApiInstruction[]>(() => tx.value?.message?.instructions ?? []);
const unresolvedLookups = computed(() => (tx.value?.message?.addressTableLookups ?? []).filter(l => !l.resolved).length);

type ConfigAction = { __kind?: string; [key: string]: unknown };
const actions = computed<ConfigAction[]>(() => {
  const list = tx.value?.actions;
  return Array.isArray(list) ? (list as ConfigAction[]) : [];
});

const vaultName = computed(() => {
  const index = tx.value?.vaultIndex;
  if (index === null || index === undefined) return null;
  return vaults.value.find(v => v.vaultIndex === index)?.name ?? (index === 0 ? "Main account" : `Account ${index}`);
});

const short = (address: string) => truncateMiddle(address);
const isYou = (address: string | null | undefined) => !!address && address === walletAddress.value;

/** An integer amount in base units as a decimal, exactly (no floating point). */
function units(raw: string, decimals: number) {
  const n = BigInt(raw);
  const base = 10n ** BigInt(decimals);
  const fraction = (n % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${(n / base).toLocaleString("en-US")}${fraction ? `.${fraction}` : ""}`;
}

// The vault's token accounts (read from the RPC), to put decimals on a plain token transfer's amount.
const vaultTokens = computed(() => {
  const vault = tx.value?.vaultAddress;
  return vault ? useNuxtData<FormattedTokenBalanceWithPrice[]>(keys.tokenBalances(vault, network.value)).data.value ?? [] : [];
});

/** A token instruction's amount with decimals: from its args (transferChecked) or the vault's source account. */
function tokenAmount(ix: ApiInstruction, raw: string) {
  const args = (ix.args ?? {}) as Record<string, unknown>;
  const source = ix.accounts.find(a => a.name === "source")?.address;
  const held = source ? vaultTokens.value.find(t => t.address === source) : undefined;
  const decimals = typeof args.decimals === "number" ? args.decimals : held?.decimals;
  const base = `${BigInt(raw).toLocaleString("en-US")} base units`;
  if (decimals === undefined) return `${base} (decimals unknown: the source isn't one of this vault's token accounts)`;
  return `${base} = ${units(raw, decimals)}${held?.symbol ? ` ${held.symbol}` : ""}`;
}

/** One line per decoded argument; lamports also in SOL, token amounts with their decimals. */
function argLines(ix: ApiInstruction): { key: string; value: string }[] {
  const args = ix.args;
  if (args === null || args === undefined) return [];
  if (typeof args !== "object") return [{ key: "value", value: String(args) }];
  return Object.entries(args as Record<string, unknown>).map(([key, value]) => {
    const integer = typeof value === "string" && /^\d+$/.test(value) ? value : null;
    if (key === "lamports" && integer) return { key, value: `${BigInt(integer).toLocaleString("en-US")} (${units(integer, 9)} SOL)` };
    if (key === "amount" && integer && /token/i.test(ix.program ?? "")) return { key, value: tokenAmount(ix, integer) };
    if (value !== null && typeof value === "object") return { key, value: JSON.stringify(value) };
    return { key, value: String(value) };
  });
}

// Wallets besides the vault that must sign the execute transaction (see utils/signers).
const extraSigners = computed(() =>
  props.backend.kind === "vault" && tx.value?.message ? extraSignerAddresses(tx.value.message.accounts, tx.value.vaultAddress) : []);
const executeHint = computed(() => executeNote(extraSigners.value, walletAddress.value));
// Only a note when the one extra signer is the connected wallet: nothing stops you executing it.
const onlyYouExecute = computed(() => extraSigners.value.length === 1 && isYou(extraSigners.value[0]));

const flags = (a: { signer: boolean; writable: boolean }) => [a.signer && "signs", a.writable && "changes"].filter(Boolean).join(" · ");

/** Who an account in an instruction is, when we know: this transaction's vault, a member, you. */
function accountRole(address: string | null) {
  if (!address) return null;
  if (address === tx.value?.vaultAddress) return vaultName.value ?? "This multisig's vault";
  if (isYou(address)) return "You";
  if (vaults.value.some(v => v.publicKey === address)) return vaults.value.find(v => v.publicKey === address)!.name;
  return null;
}

const PERMISSIONS: [number, string][] = [[1, "propose"], [2, "vote"], [4, "execute"]];
function permissions(mask: unknown) {
  const m = Number(mask);
  const can = PERMISSIONS.filter(([bit]) => (m & bit) !== 0).map(([, name]) => name);
  return can.length ? `can ${can.join(", ")}` : "no permissions";
}

/** A config change in plain words, or null when we don't know the action (shown as data instead). */
function describeAction(a: ConfigAction): string | null {
  const member = a.newMember as { key?: string; permissions?: { mask?: number } } | undefined;
  switch (a.__kind) {
    case "AddMember": return member?.key ? `Add member ${member.key} (${permissions(member.permissions?.mask)})` : null;
    case "RemoveMember": return typeof a.oldMember === "string" ? `Remove member ${a.oldMember}` : null;
    case "ChangeThreshold": return `Change the threshold to ${String(a.newThreshold)} approvals`;
    case "SetTimeLock": return `Set the time lock to ${String(a.newTimeLock)} seconds`;
    case "SetRentCollector": return a.newRentCollector ? `Send closed accounts' rent to ${String(a.newRentCollector)}` : "Stop collecting closed accounts' rent";
    case "RemoveSpendingLimit": return `Remove spending limit ${String(a.spendingLimit)}`;
    default: return null;
  }
}

function actionData(a: ConfigAction) {
  const { __kind: _kind, ...rest } = a;
  return JSON.stringify(rest, null, 2);
}

const dateTime = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString() : null);
const threshold = computed(() => multisig.value?.threshold ?? null);
const voters = computed(() => multisig.value?.voterCount ?? 0);

const voteGroups = computed(() => {
  const p = proposal.value;
  if (!p) return [];
  return ([["Approved", p.approved], ["Rejected", p.rejected], ["Cancelled", p.cancelled]] as const)
    .filter(([, list]) => list.length)
    .map(([label, list]) => ({ label, list }));
});

const noteText = computed(() => {
  const note = props.backend.note;
  if (!note) return "";
  const said = [note.description, note.amount && `Amount: ${note.amount}`].filter(Boolean).join(" · ");
  return `${said ? `“${said}” ` : ""}Not checked against the instructions.`;
});
</script>

<template>
  <div class="space-y-6 text-sm whitespace-normal">
    <!-- What it does -->
    <section class="space-y-3">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 class="font-semibold text-highlighted">
          {{ backend.kind === "config" ? "Changes to the multisig" : backend.kind === "batch" ? "Batch" : "What it does" }}
        </h3>
        <span v-if="vaultName" class="flex items-center gap-1.5 text-muted">
          signed by {{ vaultName }}
          <AddressLabel v-if="tx?.vaultAddress" :address="tx.vaultAddress" :seal="16" />
        </span>
      </div>

      <p v-if="!tx" class="text-muted">
        The transaction account is closed or wasn't indexed, so its contents can't be shown.
      </p>

      <UAlert
        v-if="executeHint"
        :color="onlyYouExecute ? 'info' : 'warning'"
        variant="subtle"
        :icon="onlyYouExecute ? 'i-lucide-info' : 'i-lucide-triangle-alert'"
        :description="executeHint"
      />

      <UAlert
        v-if="unresolvedLookups"
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :description="`${unresolvedLookups} address lookup table(s) couldn't be read, so some accounts below are unknown. Check the transaction on the explorer before voting.`"
      />

      <!-- Vault transaction: each instruction the vault will sign -->
      <ol v-if="instructions.length" class="space-y-3">
        <li
          v-for="(ix, i) in instructions"
          :key="i"
          class="rounded-lg bg-default p-4 ring ring-default"
        >
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span class="figures text-muted">{{ i + 1 }}.</span>
            <span class="font-medium text-highlighted">{{ ix.program ?? "Unknown program" }}</span>
            <span v-if="ix.name" class="key-text text-toned">{{ ix.name }}</span>
            <UBadge
              v-else
              color="warning"
              variant="subtle"
              size="sm"
            >
              Not decoded
            </UBadge>
          </div>
          <p v-if="ix.programId && !ix.program" class="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
            Program <AddressLabel
              :address="ix.programId"
              format="full"
              :seal="16"
              link
            />
          </p>
          <p v-if="!ix.name" class="mt-1.5 text-xs text-muted">
            The index can't read this instruction ({{ ix.data.length / 2 }} bytes of data). Don't vote for it unless you know exactly what it does.
          </p>

          <dl v-if="argLines(ix).length" class="mt-3 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1">
            <template v-for="line in argLines(ix)" :key="line.key">
              <dt class="text-muted">
                {{ line.key }}
              </dt>
              <dd class="key-text text-[0.8125rem] break-all text-highlighted">
                {{ line.value }}
              </dd>
            </template>
          </dl>

          <dl v-if="ix.accounts.length" class="mt-3 grid grid-cols-[max-content_1fr] items-center gap-x-6 gap-y-1.5 border-t border-default pt-3 text-xs">
            <template v-for="(account, j) in ix.accounts" :key="j">
              <dt class="text-muted">
                {{ account.name ?? `account ${j + 1}` }}
              </dt>
              <dd class="flex flex-wrap items-center gap-x-2 gap-y-1">
                <AddressLabel
                  v-if="account.address"
                  :address="account.address"
                  format="full"
                  :seal="16"
                  link
                />
                <span v-else class="text-warning">unknown (lookup table)</span>
                <UBadge
                  v-if="accountRole(account.address)"
                  :label="accountRole(account.address)!"
                  color="neutral"
                  variant="subtle"
                  size="sm"
                />
                <span v-if="flags(account)" class="text-muted">{{ flags(account) }}</span>
              </dd>
            </template>
          </dl>
        </li>
      </ol>

      <!-- Config transaction: changes to members, threshold, time lock -->
      <ol v-if="actions.length" class="space-y-2">
        <li
          v-for="(action, i) in actions"
          :key="i"
          class="rounded-lg bg-default p-4 ring ring-default"
        >
          <span class="figures text-muted">{{ i + 1 }}.</span>
          <span v-if="describeAction(action)" class="break-all text-highlighted"> {{ describeAction(action) }}</span>
          <template v-else>
            <span class="font-medium text-highlighted"> {{ action.__kind ?? "Unknown change" }}</span>
            <pre class="key-text mt-1.5 text-xs whitespace-pre-wrap break-all text-muted">{{ actionData(action) }}</pre>
          </template>
        </li>
      </ol>

      <p v-if="tx && !instructions.length && !actions.length && backend.kind !== 'batch'" class="text-muted">
        No instructions were decoded for this transaction.
      </p>
      <p v-if="backend.kind === 'batch'" class="text-muted">
        A batch holds several transactions that run one after another. Check each one on the explorer before voting.
      </p>
    </section>

    <!-- Text people wrote: claims, not facts -->
    <section v-if="backend.memo || backend.note" class="space-y-2">
      <UAlert
        v-if="backend.memo"
        color="neutral"
        variant="subtle"
        icon="i-lucide-message-square-quote"
        title="Memo, written by the proposer"
        :description="`“${backend.memo}” This is the proposer's own text; the instructions above are what actually runs.`"
      />
      <UAlert
        v-if="backend.note"
        color="neutral"
        variant="subtle"
        icon="i-lucide-message-square-quote"
        :title="`Note from ${short(backend.note.by)}, stored off chain`"
        :description="noteText"
      />
    </section>

    <!-- Votes and timing -->
    <section class="grid gap-6 sm:grid-cols-2">
      <div class="space-y-2.5">
        <h3 class="font-semibold text-highlighted">
          Votes
        </h3>
        <p v-if="!proposal" class="text-muted">
          No proposal account, so no votes to show.
        </p>
        <template v-else>
          <QuorumMeter
            v-if="threshold"
            :approved="proposal.approved.length"
            :rejected="proposal.rejected.length"
            :threshold="threshold"
            :voters="voters"
          />
          <div v-for="group in voteGroups" :key="group.label" class="space-y-1">
            <p class="text-xs text-muted">
              {{ group.label }}
            </p>
            <ul class="flex flex-wrap gap-x-4 gap-y-1">
              <li v-for="voter in group.list" :key="voter" class="flex items-center gap-1.5">
                <AddressLabel :address="voter" :seal="16" />
                <UBadge
                  v-if="isYou(voter)"
                  label="You"
                  color="primary"
                  variant="subtle"
                  size="sm"
                />
              </li>
            </ul>
          </div>
          <p v-if="!voteGroups.length" class="text-muted">
            No votes yet.
          </p>
        </template>
      </div>

      <div class="space-y-2.5">
        <h3 class="font-semibold text-highlighted">
          History
        </h3>
        <dl class="grid grid-cols-[max-content_1fr] items-center gap-x-6 gap-y-1.5">
          <template v-if="backend.created">
            <dt class="text-muted">
              Proposed
            </dt>
            <dd class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span class="figures">{{ dateTime(backend.created.blockTime) ?? "Time unknown" }}</span>
              <template v-if="backend.created.by">
                by <AddressLabel :address="backend.created.by" :seal="16" />
              </template>
              <ULink :to="explorerUrl('tx', backend.created.signature)" target="_blank" class="text-muted underline decoration-dotted underline-offset-3 hover:text-highlighted">
                view
              </ULink>
            </dd>
          </template>
          <template v-if="backend.timeLockEndsAt && !backend.executed">
            <dt class="text-muted">
              Can execute from
            </dt>
            <dd class="figures">
              {{ dateTime(backend.timeLockEndsAt) }}
            </dd>
          </template>
          <template v-if="backend.executed">
            <dt class="text-muted">
              Executed
            </dt>
            <dd class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span class="figures">{{ dateTime(backend.executed.blockTime) ?? "Time unknown" }}</span>
              <ULink :to="explorerUrl('tx', backend.executed.signature)" target="_blank" class="text-muted underline decoration-dotted underline-offset-3 hover:text-highlighted">
                view
              </ULink>
            </dd>
          </template>
          <template v-if="tx">
            <dt class="text-muted">
              Transaction account
            </dt>
            <dd>
              <AddressLabel :address="tx.address" :seal="16" link />
            </dd>
          </template>
          <template v-if="proposal">
            <dt class="text-muted">
              Proposal account
            </dt>
            <dd>
              <AddressLabel :address="proposal.address" :seal="16" link />
            </dd>
          </template>
        </dl>
      </div>
    </section>
  </div>
</template>
