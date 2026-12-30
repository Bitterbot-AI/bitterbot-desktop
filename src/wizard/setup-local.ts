import { discoverLocalModels, listLocalModels } from "../agents/local-inventory.js";
import { LOCAL_RUNTIMES } from "../agents/local-route.js";
import { configureLocalModel, testLocalModel, type LocalTest } from "../agents/local-setup.js";
import type { BitterbotConfig } from "../config/types.js";
import { applyLocalOnlyPreset } from "./onboarding.first-boot.js";
import { WizardCancelledError, type WizardPrompter, type WizardSelectOption } from "./prompts.js";

const back = { value: "back", label: "Back to connection choices" };
const help = [
  "Run the server on the machine hosting Bitterbot. In Docker or WSL, localhost may be separate. Use terminal advanced setup for another address or a protected server.",
  "Ollama • Install from https://ollama.com/download and download a chat model in Ollama. For example, run ollama pull qwen3:4b on the host. Start Ollama on port 11434.",
  "LM Studio • Install from https://lmstudio.ai/download, download a chat model and start the local server on port 1234. Leave the model unloaded for automatic setup, or load it with at least 16,384 context tokens.",
  "Check the model’s license, download size and memory needs in the serving app. Return here and retry when ready.",
].join("\n\n");

function localBase(base: BitterbotConfig, existing: boolean) {
  return existing
    ? base
    : applyLocalOnlyPreset({
        ...base,
        tools: {
          ...base.tools,
          web: { ...base.tools?.web, search: { ...base.tools?.web?.search, enabled: false } },
        },
      });
}

export async function configureInstalledModel(
  base: BitterbotConfig,
  ref: string,
  existing: boolean,
  download: boolean,
) {
  const slash = ref.indexOf("/");
  const runtime = ref.slice(0, slash);
  const id = ref.slice(slash + 1);
  if (slash < 1 || !id || (runtime !== "ollama" && runtime !== "lmstudio")) {
    throw new Error("Expected ollama/<tag> or lmstudio/<model ID>.");
  }
  const inventory = await listLocalModels(runtime);
  const matches = inventory.candidates.filter((m) => m.id === id);
  if (matches.length !== 1)
    throw new Error(
      inventory.problem ??
        "No unique installed model with that ID. Check the runtime’s model list.",
    );
  const test = await testLocalModel(base, matches[0]);
  return {
    ...configureLocalModel(localBase(base, existing), test.candidate, {
      restrict: true,
      tools: false,
      download,
    }),
    test,
  };
}

export async function chooseLocalModel(
  base: BitterbotConfig,
  prompter: WizardPrompter,
  existing: boolean,
) {
  const ask = async (message: string, options: WizardSelectOption[], kind: string) => {
    const value = await prompter.select({
      message,
      options,
      initialValue: options[0].value,
      data: { kind },
    });
    if (!options.some((o) => o.value === value))
      throw new WizardCancelledError("Choose one of the offered options.");
    return value;
  };
  for (;;) {
    const progress = prompter.progress("Checking Ollama and LM Studio on the gateway…");
    const inventory = await discoverLocalModels(prompter.signal);
    progress.stop();
    const candidates = inventory.flatMap((r) => r.candidates);
    const status = inventory
      .map(
        (r) =>
          LOCAL_RUNTIMES[r.runtime].name + " • " + (r.problem ?? r.candidates.length + " found"),
      )
      .join("\n");
    const options = candidates.map((m, i) => ({
      value: "candidate-" + i,
      label: m.id,
      hint: [
        LOCAL_RUNTIMES[m.runtime].name,
        m.loaded === undefined ? null : m.loaded ? "Loaded" : "Installed",
        m.window
          ? (m.loaded === false ? "Up to " : "") +
            m.window.toLocaleString("en-US") +
            " context tokens"
          : null,
        m.bytes ? (m.bytes / 1e9).toFixed(1) + " GB" : null,
      ]
        .filter(Boolean)
        .join(" · "),
    }));
    const value = await ask(
      status +
        "\n\n" +
        (options.length
          ? "Select a model to load and test on the gateway. The first load can take several minutes. Only synthetic text and an inert tool check will be sent. No personal messages or files." +
            (candidates.some((m) => m.runtime === "lmstudio")
              ? "\n\nLM Studio can load the selected model on demand, including after it goes idle. Turn off LM Link to keep inference on this machine."
              : "")
          : help),
      [
        ...options,
        { value: "retry", label: "Check again" },
        ...(options.length ? [{ value: "help", label: "Set up another model" }] : []),
        back,
      ],
      options.length ? "local-models" : "local-install",
    );
    if (value === "back") return;
    if (value === "retry") continue;
    if (value === "help") {
      await prompter.note(help, "Install a local model", { data: { kind: "local-install" } });
      continue;
    }
    const choice = candidates[options.findIndex((o) => o.value === value)];
    let test: LocalTest;
    const check = prompter.progress("Testing a private sample conversation…");
    try {
      test = await testLocalModel(base, choice, prompter.signal);
      check.stop();
    } catch (err) {
      check.stop();
      const reason =
        err instanceof Error &&
        /^(Bitterbot needs|No complete|The server did not confirm|The local model timed out|Choose an installed|Ollama did not report|LM Studio (?:has this instance|could not load))/.test(
          err.message,
        )
          ? err.message
          : "Check the server and the loaded model, then try again.";
      await prompter.note(reason + " No settings changed.", "Couldn’t verify " + choice.id);
      continue;
    }
    const mode = await ask(
      choice.id +
        " replied in " +
        (test.latencyMs / 1000).toFixed(1) +
        " s with " +
        test.window.toLocaleString("en-US") +
        " context tokens. " +
        (test.tools ? "The tool check passed." : "Tools are unverified and will stay off.") +
        "\n\n" +
        (existing
          ? "Other model overrides, hosted fallbacks and remote AI services will be blocked under the restriction. Pinned chats keep their selection and may need a different model. Existing channels and network settings stay in place."
          : "Peer sharing, discovery, startup updates, web search and live pricing will start off. Channels and other online features are separate settings."),
      [
        {
          value: "restrict",
          label: "Restrict AI to this model",
          hint: "Chat, background generation and memory processing stay local. This is not a network firewall.",
        },
        ...(existing && !base.models?.localOnly
          ? [
              {
                value: "default",
                label: "Change the default chat model only",
                hint: "Other agents, memory and background services may continue to use cloud providers.",
              },
            ]
          : []),
        { value: "retry", label: "Try another model" },
        back,
      ],
      "local-review",
    );
    if (mode === "back") return;
    if (mode === "retry") continue;
    let download = false;
    if (mode === "restrict") {
      const memory = await ask(
        "Semantic recall uses a separate local embedding model. Your existing notes are kept.",
        [
          {
            value: "defer",
            label: "Skip the download",
            hint: "Semantic recall needs a configured local file or a later download.",
          },
          {
            value: "download",
            label: "Allow a memory model download on first use",
            hint: base.agents?.defaults?.memorySearch?.local?.modelPath
              ? "Uses your configured embedding source. Size may vary."
              : "EmbeddingGemma • about 330 MB from Hugging Face.",
          },
          back,
        ],
        "local-memory",
      );
      if (memory === "back") return;
      download = memory === "download";
    }
    let tools = false;
    if (test.tools) {
      const access = await ask(
        "What can this model do during chat?",
        [
          { value: "off", label: "Chat without tools" },
          {
            value: "read",
            label: "Allow read-only memory and agent status tools",
            hint: "Normal permissions and privacy rules still apply.",
          },
          back,
        ],
        "local-tools",
      );
      if (access === "back") return;
      tools = access === "read";
    }
    const next = localBase(base, existing);
    return {
      ...configureLocalModel(next, test.candidate, {
        restrict: mode === "restrict",
        download,
        tools,
      }),
      test,
    };
  }
}
