import { useState } from "react";
import { selectAttachments, useAttachmentStore } from "../../stores/attachment-store";
import { useDraftStore } from "../../stores/draft-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { useModelsStore } from "../../stores/models-store";
import { ReportSample } from "../sample/ReportSample";
const examples = [
  [
    "Compare two files",
    "Compare these two files. Show the changed rows, highlight missing data and summarize what matters.",
  ],
  [
    "Diagnose a problem",
    "Help me diagnose the problem below. Explain the likely cause and suggest safe next steps without taking any action.",
  ],
  [
    "Draft a weekly brief",
    "Draft a weekly brief from the material below. Include changes, supporting figures and open questions. Keep it in this conversation.",
  ],
];
export function Starters({ sessionKey }: { sessionKey: string }) {
  const available = useGatewayStore((s) => s.hello?.features?.methods?.includes("chat.draft"));
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem("bb.hideStarters") === "1";
    } catch {
      return false;
    }
  });
  const text = useDraftStore((s) => s.drafts[sessionKey]);
  const model = useModelsStore((s) => s.sessionModels[sessionKey]);
  const files = useAttachmentStore(selectAttachments(sessionKey));
  if (hidden) return null;
  if (!available)
    return (
      <div className="text-center text-sm pb-3">
        <ReportSample key={sessionKey} />
        <p className="mt-2 text-muted-foreground">Draft only needs a newer gateway.</p>
      </div>
    );
  return (
    <section
      aria-label="First steps"
      className="mx-auto max-w-[740px] w-full px-4 pb-3 text-sm text-ink-secondary overflow-y-auto"
    >
      {!text && (
        <div className="flex flex-wrap justify-center gap-2 pb-3">
          <ReportSample key={sessionKey} />
          {examples.map(([title, prompt]) => (
            <button
              type="button"
              key={title}
              className="border border-line px-3 py-2 rounded-xl hover:bg-hover"
              onClick={() => {
                const store = useDraftStore.getState();
                if (store.drafts[sessionKey]) return;
                store.setDraftOnly(sessionKey, true);
                store.setDraft(sessionKey, prompt + "\n");
                document.getElementById("chat-compose")?.focus();
              }}
            >
              {title}
            </button>
          ))}
        </div>
      )}
      <p className="text-center">
        Choose a starter, check the provider and attach only what you want to share.
      </p>
      <p className="text-center break-words">
        On Send, the gateway passes the prompt and relevant context to{" "}
        {model?.provider || "the configured model provider (check Models & Keys)"}.{" "}
        {files.length
          ? "Included files · " + files.map((f) => f.name).join(", ")
          : "No attachments."}{" "}
        <button
          className="underline"
          onClick={() => {
            setHidden(true);
            try {
              localStorage.setItem("bb.hideStarters", "1");
            } catch {
              /* optional */
            }
          }}
        >
          Hide tips
        </button>
      </p>
    </section>
  );
}
