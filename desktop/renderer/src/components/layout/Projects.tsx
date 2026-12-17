import { Folder, Paperclip, Plus, Settings2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { organize, useCanOrganize } from "../../lib/organize";
import { useGatewayStore } from "../../stores/gateway-store";
import { useProjectsStore, type Project } from "../../stores/projects-store";
import { Button } from "../ui/button";
import { useConfirm } from "../ui/confirm-dialog";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "../ui/dialog";

const control = "mt-1 w-full rounded-lg border border-control bg-canvas px-3 py-2 text-sm text-ink";

export function Projects() {
  const available = useCanOrganize();
  const enabled = useGatewayStore((s) => s.hello?.features?.methods?.includes("projects.create"));
  const projects = useProjectsStore((s) => s.projects);
  const [selected, setSelected] = useState<string>();
  const [busy, setBusy] = useState(false);
  const project = projects.find((p) => p.id === selected);
  if (!available || !enabled) return null;
  async function start(id: string) {
    setBusy(true);
    try {
      await organize("chat-" + crypto.randomUUID(), { projectId: id }, true);
    } catch {
      toast.error("Couldn’t start a project chat. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="shrink-0 px-3 pb-4" aria-label="Projects">
      <div className="flex items-center justify-between pl-3 text-xs text-ink-muted">
        <h2>Projects</h2>
        <button
          type="button"
          aria-label="Create project"
          title="Create project"
          className="grid size-8 place-items-center rounded-md hover:bg-hover"
          onClick={() => setSelected("new")}
        >
          <Plus className="size-4" />
        </button>
      </div>
      {projects.map((p) => (
        <div key={p.id} className="flex items-center">
          <button
            disabled={busy}
            title={"New chat in " + p.name}
            aria-label={"New chat in " + p.name}
            className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-3 text-sm hover:bg-hover"
            type="button"
            onClick={() => void start(p.id)}
          >
            <Folder className="size-4 shrink-0" />
            <span className="truncate">{p.name}</span>
            <Plus className="ml-auto size-3.5 shrink-0" />
          </button>
          <button
            type="button"
            aria-label={"Manage " + p.name}
            title="Instructions and files"
            onClick={() => setSelected(p.id)}
            className="grid size-8 place-items-center rounded-md text-ink-secondary hover:bg-hover"
          >
            <Settings2 className="size-4" />
          </button>
        </div>
      ))}
      {selected && (selected === "new" || project) && (
        <EditProject key={selected} project={project} close={() => setSelected(undefined)} />
      )}
    </section>
  );
}

function EditProject({ project, close }: { project?: Project; close: () => void }) {
  const referenceOnly = useProjectsStore((s) => s.referenceOnly);
  const [name, setName] = useState(project?.name ?? "");
  const [prompt, setPrompt] = useState(project?.systemPrompt ?? "");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [confirm, confirmation] = useConfirm();
  const store = useProjectsStore.getState();
  async function run(fn: () => Promise<unknown>, done = false) {
    setBusy(true);
    setFailure("");
    try {
      await fn();
      const error = useProjectsStore.getState().error;
      if (error) setFailure(error);
      else if (done) close();
    } catch {
      setFailure("Couldn’t read this file. Try a smaller UTF-8 text file.");
    } finally {
      setBusy(false);
    }
  }
  async function upload(file: File) {
    if (!project) return;
    if (file.size > 256000 || !/\.(txt|md|csv)$/i.test(file.name)) {
      setFailure("Choose a TXT, Markdown or CSV file up to 256 KB.");
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const content = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
    await store.uploadFile(project.id, file.name, content);
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className="max-w-lg grid-cols-[minmax(0,1fr)]">
        <DialogTitle>{project ? "Project settings" : "New project"}</DialogTitle>
        <DialogDescription>
          {referenceOnly
            ? "Chats share project instructions and can read the files you add here. Personal memory, browsing and computer controls are off."
            : "This gateway hasn’t confirmed project isolation. Chats may use personal memory and computer tools."}{" "}
          Only add material you trust.
        </DialogDescription>
        <form
          className="flex min-w-0 flex-col gap-4 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void run(
              () =>
                project
                  ? store.updateProject(project.id, { name: name.trim(), systemPrompt: prompt })
                  : store.createProject(name.trim(), prompt),
              true,
            );
          }}
        >
          <label>
            Project name
            <input
              className={control}
              required
              value={name}
              maxLength={100}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Instructions
            <textarea
              rows={4}
              className={control}
              value={prompt}
              maxLength={12000}
              onChange={(e) => setPrompt(e.target.value)}
            />
          </label>
          {project ? (
            <fieldset disabled={busy} className="min-w-0 space-y-2">
              <legend>Reference files</legend>
              <p className="text-xs text-ink-secondary">
                TXT, Markdown or CSV · 256 KB total. Changes to files take effect immediately.
              </p>
              {project.knowledgeBase.files.map((f) => (
                <div key={f.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{f.name}</span>
                  <button
                    type="button"
                    aria-label={"Remove " + f.name}
                    onClick={async () => {
                      if (
                        await confirm({
                          title: "Remove file?",
                          description: f.name,
                          destructive: true,
                          actionLabel: "Remove",
                        })
                      )
                        void run(() => store.deleteFile(project.id, f.id));
                    }}
                  >
                    Remove
                  </button>
                </div>
              ))}
              <label className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-control text-sm text-ink-secondary hover:bg-canvas hover:text-ink focus-within:ring-2 focus-within:ring-ring">
                <Paperclip className="size-4" aria-hidden="true" />
                Add file
                <input
                  type="file"
                  className="sr-only"
                  aria-label="Add project file"
                  accept=".txt,.md,.csv"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void run(() => upload(file));
                  }}
                />
              </label>
            </fieldset>
          ) : (
            <p className="text-xs text-ink-secondary">
              You can add reference files in project settings after creation.
            </p>
          )}
          {failure && <p role="alert">{failure}</p>}
          <Button disabled={busy || !name.trim()} type="submit">
            {busy ? "Saving…" : project ? "Save changes" : "Create project"}
          </Button>
        </form>
        {confirmation}
      </DialogContent>
    </Dialog>
  );
}
