import { kronusApi } from "~/utils/backend";

/**
 * The read-only assistant's panel: whether the API offers it, whether the panel is open, and a
 * question to send as soon as it opens (the "Explain" buttons use that).
 */
export function useAssistant() {
  const enabled = useState<boolean | null>("assistant:enabled", () => null);
  const open = useState("assistant:open", () => false);
  const queued = useState<string | null>("assistant:queued", () => null);

  async function load() {
    if (enabled.value !== null) return;
    enabled.value = await kronusApi.assistantStatus().then(s => s.enabled === true).catch(() => false);
  }

  function ask(question?: string) {
    queued.value = question?.trim() || null;
    open.value = true;
  }

  return { enabled: computed(() => enabled.value === true), open, queued, load, ask };
}
