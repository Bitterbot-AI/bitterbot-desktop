import { useGatewayStore } from "../../stores/gateway-store";
import { useConfirm } from "../ui/confirm-dialog";

export function useMemoryReview() {
  const [confirm, confirmElement] = useConfirm();
  const request = useGatewayStore((s) => s.request);
  // Preview only through the read-only endpoint. Old gateways might
  // ignore unexpected parameters on a mutating request.
  const reviewChange = async (id: string, text?: string, agentId?: string) => {
    const { hello, client } = useGatewayStore.getState();
    const editing = text !== undefined;
    let impact = editing
      ? "This will replace the saved memory."
      : "This will delete the memory from search. You can’t undo this.";
    let planHash: string | undefined;
    if (hello?.features?.methods?.includes("memory.forgetPreview")) {
      const preview = await request<{ planHash: string; counts: Record<string, number> }>(
        "memory.forgetPreview",
        { id, ...(editing ? { text } : {}), ...(agentId ? { agentId } : {}) },
      );
      if (!preview?.planHash || !preview.counts)
        throw new Error("The impact of this change is unavailable.");
      planHash = preview.planHash;
      const labels: Record<string, string> = {
        derivedChunks: "derived memories removed",
        factsRetired: "facts retired",
        ownerFactsKept: "owner facts kept",
        factsEvidenceStripped: "facts losing evidence",
        factsRelinked: "facts relinked",
        edgesClosed: "links closed",
        edgesStripped: "links losing evidence",
        edgesRelinked: "links relinked",
        insightsFlagged: "insights flagged",
        preferences: "preferences affected",
        curiosityFindings: "findings affected",
        dreamUtility: "dream records affected",
      };
      const effects = Object.entries(labels).flatMap(([key, label]) =>
        preview.counts[key] > 0
          ? [
              preview.counts[key] +
                " " +
                (preview.counts[key] === 1
                  ? label
                      .replace("memories", "memory")
                      .replace(/\b(fact|link|insight|preference|finding|record)s\b/g, "$1")
                  : label),
            ]
          : [],
      );
      if (effects.length) impact += " " + effects.join(" · ");
    }
    if (useGatewayStore.getState().client !== client) return null;
    const ok = await confirm({
      title: editing ? "Replace this memory?" : "Forget this memory?",
      description: impact,
      actionLabel: editing ? "Replace memory" : "Forget",
      destructive: !editing,
    });
    return ok && useGatewayStore.getState().client === client
      ? planHash
        ? { planHash }
        : {}
      : null;
  };
  return [reviewChange, confirmElement] as const;
}
