<script setup lang="ts">
import { useChat } from "@ai-sdk/vue";
import { DefaultChatTransport, getToolName, isTextUIPart, isToolUIPart, type UIMessage } from "ai";
import { isToolStreaming } from "@nuxt/ui/utils/ai";
import { kronusApi } from "~/utils/backend";

// The read-only assistant (kronus-backend's /assistant route). It looks things up in the index and
// explains them; it has no way to sign, vote or send. Answers show as plain text: no links or images.
const props = defineProps<{ multisigAddress: string }>();

const { network } = useConnection();
const { open, queued } = useAssistant();
const input = ref("");

// The API reads only the text of the last 24 turns (it looks tool results up again itself) and refuses
// bodies over 64 KB, so send just that text, leaving out the oldest turns when a conversation runs long.
const MAX_QUESTION = 4000;
const MAX_TURNS = 24;
const MAX_BODY = 60_000;
function requestBody(id: string, messages: UIMessage[]) {
  const turns = messages.slice(-MAX_TURNS).flatMap((m) => {
    const parts = m.parts.filter(isTextUIPart).map(p => ({ type: "text" as const, text: p.text }));
    return parts.length ? [{ id: m.id, role: m.role, parts }] : [];
  });
  while (turns.length > 1 && JSON.stringify({ id, messages: turns }).length > MAX_BODY) turns.shift();
  return { id, messages: turns };
}

// A fresh conversation for each multisig and network.
const { messages, status, error, sendMessage, regenerate, stop, clearError } = useChat(() => ({
  id: `${network.value}:${props.multisigAddress}`,
  transport: new DefaultChatTransport({
    api: kronusApi.assistantUrl(network.value, props.multisigAddress),
    prepareSendMessagesRequest: ({ id, messages }) => ({ body: requestBody(id, messages) }),
  }),
}));

const busy = computed(() => status.value === "submitted" || status.value === "streaming");

function send(text: string) {
  const question = text.trim();
  if (!question || busy.value) return;
  clearError();
  sendMessage({ text: question });
}

function onSubmit() {
  send(input.value);
  input.value = "";
}

function newConversation() {
  clearError();
  messages.value = [];
  input.value = "";
}

// An "Explain" button queues a question and opens the panel; it goes out once the chat is free.
watch([open, queued, busy], () => {
  if (!open.value || !queued.value || busy.value) return;
  const question = queued.value;
  queued.value = null;
  send(question);
}, { immediate: true });

const suggestions = [
  "Who can move funds, and how many approvals does it take?",
  "What is waiting for a vote, and what does each one do?",
  "What do the vaults hold?",
  "Explain the most recent transaction.",
];

function toolLabel(part: { type: string; input?: unknown }) {
  const input = (part.input ?? {}) as { status?: string; index?: number; vaultIndex?: number };
  switch (getToolName(part as never)) {
    case "getMultisig": return "Read the multisig's settings and vaults";
    case "listTransactions": return input.status ? `Listed ${input.status} transactions` : "Listed transactions";
    case "getTransaction": return input.index ? `Read transaction #${input.index}` : "Read a transaction";
    case "getVaultBalances": return input.vaultIndex === undefined ? "Read a vault's balances" : `Read vault ${input.vaultIndex}'s balances`;
    case "listContacts": return "Read the address book";
    default: return "Looked something up";
  }
}

// Errors before the answer starts arrive as the API's JSON body ({ error }); show just the message.
const errorMessage = computed(() => {
  const raw = error.value?.message ?? "";
  try {
    return (JSON.parse(raw) as { error?: string }).error ?? raw;
  } catch {
    return raw;
  }
});
</script>

<template>
  <USlideover
    v-model:open="open"
    side="right"
    title="Ask about this multisig"
    description="Read-only: it looks things up and explains them, but can't sign, vote or send. It can be wrong, so check the decoded instructions before you vote."
    :ui="{ content: 'sm:max-w-lg', body: 'flex flex-col' }"
  >
    <template #actions>
      <UButton
        v-if="messages.length"
        icon="i-lucide-plus"
        label="New"
        color="neutral"
        variant="ghost"
        size="sm"
        :disabled="busy"
        title="Start a new conversation"
        class="cursor-pointer"
        @click="newConversation"
      />
    </template>

    <template #body>
      <div v-if="!messages.length" class="flex flex-1 flex-col justify-end gap-2">
        <p class="text-sm text-muted">
          Try asking:
        </p>
        <UButton
          v-for="suggestion in suggestions"
          :key="suggestion"
          :label="suggestion"
          color="neutral"
          variant="outline"
          class="justify-start text-left whitespace-normal"
          @click="send(suggestion)"
        />
      </div>

      <UChatMessages
        v-else
        :messages="messages"
        :status="status"
        compact
        should-auto-scroll
      >
        <template #part="{ part, streaming }">
          <UChatTool
            v-if="isToolUIPart(part)"
            :text="toolLabel(part)"
            :streaming="isToolStreaming(part, streaming)"
            :error="part.state === 'output-error'"
            icon="i-lucide-search"
          />
          <p v-else-if="isTextUIPart(part)" class="text-sm/6 whitespace-pre-wrap break-words">
            {{ part.text }}
          </p>
        </template>
      </UChatMessages>
    </template>

    <template #footer>
      <!-- Next to the question box, so it stays in view however long the conversation is. -->
      <div class="flex w-full flex-col gap-2">
        <UAlert
          v-if="error"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :description="errorMessage"
          close
          @update:open="clearError()"
        />
        <UChatPrompt
          v-model="input"
          :status="status"
          :error="error"
          placeholder="Ask about members, votes, vaults or a transaction"
          :maxlength="MAX_QUESTION"
          variant="subtle"
          class="w-full"
          @submit="onSubmit"
        >
          <UChatPromptSubmit
            :status="status"
            @stop="stop()"
            @reload="regenerate()"
          />
        </UChatPrompt>
      </div>
    </template>
  </USlideover>
</template>
