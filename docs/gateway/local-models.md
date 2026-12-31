---
summary: "Run Bitterbot on local LLMs (LM Studio, vLLM, LiteLLM, custom OpenAI endpoints)"
read_when:
  - You want to serve models from your own GPU box
  - You are wiring LM Studio or an OpenAI-compatible proxy
  - You need the safest local model guidance
title: "Local Models"
---

# Local models

Run `bitterbot onboard` and choose **Run a local model**. For a terminal, use
`bitterbot onboard --no-browser` and select QuickStart. After setup, open
**Models & Keys → Set up a local model** as an administrator. The gateway
tests the connection. If you open Bitterbot from a phone, install the model
on the computer that runs the gateway.

## Get to your first message

1. Start [Ollama](https://ollama.com/download) with an installed chat model
   or [LM Studio](https://lmstudio.ai/download) with its local server running.
   Check the model's license, disk space and memory needs before downloading.
   For example, run `ollama pull qwen3:4b` on the gateway machine. In LM Studio,
   download a chat model such as Qwen3 4B Instruct 2507 and start the server in
   **Developer** or run `lms server start --port 1234 --bind 127.0.0.1`. Keep the
   server running. Leave the model unloaded for automatic setup.
2. Choose the installed model. Bitterbot checks Ollama on `127.0.0.1:11434`
   and LM Studio on `127.0.0.1:1234`. If the list is empty, follow the instructions
   in setup and choose **Check again**. There is no API key to paste.
   For LM Studio models in the wizard, **Installed** shows the maximum known
   context. Bitterbot will request
   up to 16,384 tokens for the selected model and check the actual allocation.
   **Loaded** shows the current usable context. Bitterbot leaves running
   instances alone.
3. Wait for the test result. A first GPU load can take several minutes. If it times out, let the model finish loading in the server and retry. The test sends
   generated text through the agent loop. It doesn't send your files, conversation
   history or memories. A separate tool check uses a disposable verification code.
4. Review the route and choose whether to allow a separate embedding download.
   If the tool test passes, choose [tool access](#choose-tool-access) for this model.
5. Choose your voice and whether to keep the gateway running. Select **Finish**.
   Keep the setup tab open while the gateway restarts. When **Open Chat** appears,
   send a message and check the active model in the chat picker. The latency
   in setup was measured before any service handoff. In restricted mode, use
   **Test chat** in **Models & Keys** to check the saved model from the running gateway.

## Choose tool access

In **Models & Keys**, select **Set up a local model** and choose the installed
model. To keep your API default, choose **Add to Chat and keep my default**.
After the test, select one of these settings for the model across conversations.

| Choice                                        | Provider setting     | What it allows                                                                   |
| --------------------------------------------- | -------------------- | -------------------------------------------------------------------------------- |
| Chat without tools                            | `localTools: "off"`  | Chat only. This is the setup default and applies if the tool check fails.        |
| Allow read-only memory and agent status tools | `localTools: "read"` | Memory search, retrieval, memory status and self state where permitted.          |
| Use all permitted tools, like an API model    | `localTools: "full"` | The agent's normal tools, including discovery and use of tools loaded on demand. |

Full access can include editing files, running commands and sending data to
online services. Choose it only for a model and server you trust. Agent, guest,
sandbox, approval and provider rules still apply. Restricting inference to a
local model does not disconnect tools from the network. Tool selection and
argument accuracy vary by model. The setup test checks one harmless round trip.

With full access, describe the task in ordinary language. For example, ask
“In notes.txt, replace pending with approved and leave the rest unchanged.”
Bitterbot gives the model short instructions for the tools it can use. For
simple English requests it can narrow the available tools to one operation.
For a recognized answer-only file lookup, the model has no tools while
answering from the file. This is a reliability aid. Keep workspace and tool
restrictions in place for untrusted content.

For questions like “Who can you delegate to and which model are you using?”,
Bitterbot can guide a local model through separate read-only checks for this
session, delegation targets, feature settings and past discussions. Each check
requires a native tool call. A model check cannot set an override. Independent
checks receive the original question without earlier results from the same
turn. Bitterbot closes the tools before answering. For straightforward
capability checks it reports the verified results directly. It checks both
the current setting and the tools available to this agent. For example, web
search can be on while a particular agent has no permission to use it.
For delegation it checks which agents are listed and whether this agent can
start a delegated session.

For simple room quotes from a named discussion, Bitterbot can check the
headcount and budget directly. It pairs each capacity with its quoted price,
uses whole cents or pence and counts an exact match as a fit. An immediate
follow-up about more or fewer guests can reuse the same quotes. This works
with explicit totals in a single currency ($, £ or €) and straightforward
English notes. Complex requests and unrecognized formats still rely on the
model. Check important conclusions against the original evidence.

For a clearly named subject, the local model can receive just the matching
search snippets, with citations and corrections preserved. This can miss
aliases or notes that omit the name. If the only check is a memory search
and it returns no matching notes or settled facts, Bitterbot reports that
it could not verify the answer. The stored notes and tool history stay
intact. If the initial index is still building, an explicit memory lookup can
wait up to 20 seconds for it. Background searches continue without waiting.

For requests like “Read east.txt and west.txt and put the two codes in
pairs.txt, one per line,” Bitterbot can guide smaller models one step at a
time. Each step still requires a native model call and the usual permissions.
For recognized sequences, a missing or incomplete input stops the next
write. A request to read back the result gets its own read after a successful
change. A requested text backup must match the complete read before the
original can be edited. Earlier changes are not rolled back if a later step
fails.

File guidance covers short English requests with simple filenames. More
complex paths and ambiguous instructions use normal model tool selection.
If a pending generation comes back empty or the model changes a recognized
filename, Bitterbot can try that step once more before dispatch. It rejects a
remaining mismatch, discards incomplete arguments and never turns a text
reply into an action. This retry never repeats a dispatched tool.
Review the tool result before repeating an action that might have succeeded.

Upgrades keep saved choices. Check the badge beside each local provider in
**Models & Keys**. Changing chat models leaves memory indexing settings in place.
If you set `memorySearch.sources` explicitly, include `"skills"` to index shared
skills. Leaving the source list unset preserves automatic skill indexing when
skills are configured.
For scripted installs, after testing, set the provider's mode explicitly, for
example `bitterbot config set models.providers.local-ollama.localTools full`.
Use your actual provider ID. Repeating non-interactive setup resets that model
to chat only.

## Run the gateway in WSL and the model on Windows

Install the model once in Ollama or LM Studio on Windows. Keep the server
on its default loopback address and run `bitterbot onboard` inside WSL.
Choose **Run a local model**. Models reached through Windows have a **Windows**
label. You can use one app in Linux and the other in Windows.

Bitterbot checks each Linux port first. If the connection is refused, it
uses Windows' built-in `curl.exe` through WSL interoperability to check
the same port on Windows. Leave Windows interoperability and the Windows
drive mount enabled. You can keep the firewall and WSL networking defaults.
No forwarding service, host IP or second model download is needed.

Existing guided connections work after upgrading and restarting the gateway.
Bitterbot verifies the saved model before sending chat and keeps the same
connection through loading and generation. A Linux server that responds,
even with a key error, takes precedence. If the wrong model appears, check
for a Linux server or older forwarding helper on that port. For a server
with authentication or a custom address, use manual setup.

## Start again after a Windows reboot

Select **Keep Bitterbot running in the background** during setup, or run
`bitterbot gateway install` in your usual Windows account. Bitterbot registers a
Scheduled Task for that account. It starts when you sign in, including after a
reboot. You can close your terminal. Signing out ends the session.

On native Windows, the task waits 15 seconds after sign-in. If the first launch
is interrupted, Windows tries again a minute later. It leaves a running gateway
alone and respects `bitterbot gateway stop`. Use `bitterbot gateway start` to
resume before the next sign-in. To update an older native Windows task after
upgrading Bitterbot, run `bitterbot gateway install --force` in the same account
and profile.

The model app has its own startup setting. On the gateway computer, check the
app you selected.

- **Ollama** – Open Windows **Settings → Apps → Startup** and enable Ollama.
  Keep the local server on port 11434.
- **LM Studio** – In [LM Studio settings](https://lmstudio.ai/docs/developer/core/headless),
  open **Developer** and switch on **Developer mode** to reveal **Enable Local
  LLM Service**. Turn the service on. You can then turn Developer mode off.
  Some versions call this **Run the LLM service on login**. Under **Model Server**,
  start the local server on port 1234 and leave it running. LM Studio restores
  the last server state.
  You can leave the model unloaded.

After signing in, run `bitterbot gateway status` and send a message. The gateway
can come up before the model app. If the first request reports that the server
is unavailable, open the app, check its local server and try the message again.
Your saved model and memory settings stay in place. Use
`bitterbot gateway restart` to restart just the gateway or `bitterbot gateway uninstall` to remove
its sign-in task. Neither command changes the model app’s startup settings.

## Decide where data goes

**Restrict AI to this model** limits built-in chat and background generation
to the selected gateway runtime. Hosted fallbacks are blocked. Speech and
automatic media processing are disabled. Ollama tags marked as hosted are
excluded and a changed digest requires another check. If Ollama unloads the
model while idle, the next request reloads it with the tested context.

LM Studio setup records the [library key](https://lmstudio.ai/docs/developer/rest/list),
instance ID, and variant and file size when reported. These checks cannot prove
the identity or location of the weights. Use a trusted runtime and disable
[LM Link](https://lmstudio.ai/docs/developer/core/lmlink) to keep inference on this
machine. A loopback server can still forward requests to other devices.

For an installed LM Studio model with its standard ID, Bitterbot can
[load the model](https://lmstudio.ai/docs/developer/rest/load) again on demand
after eviction. It verifies the resulting instance and context before sending
text. A load may keep the model in memory until you unload it. If you assigned a
custom identifier, reload that exact instance yourself or select the installed
model in setup. Repeat setup for connections saved before automatic loading was
available. Use **Test chat** to check the saved route.

On a new installation, web search, peer sharing, A2A, live model discovery,
startup update checks and live pricing start off. This setting does not
isolate the computer from the internet. Channels, online services, scheduled
tasks, plugins, downloads and the server itself have separate network behavior.
Existing integrations stay configured. Review them separately.

**Add to Chat and keep my default** lets you keep your API model as the
default on an unrestricted installation. Add each local model once. Use
the model picker beside the message box to switch the current conversation
and **Reset to default** to return to your API model. Switching takes effect
on the next message, without restarting the gateway. Conversation history
may be sent to the next provider you choose. Indexing and background tasks
keep their own settings.

**Change the default chat model only** is available on existing unrestricted
installations. Bitterbot still checks the selected Ollama tag against the
tested digest and guided LM Studio models against the saved library details.
Other agents and background work can keep using hosted providers.
An existing conversation may have a model override. Use **Reset to default** in
that conversation or choose another allowed model. To leave restricted mode,
open **Control Center → Models & Keys → Use an API model** as the owner.
Review the hosted provider, confirm removal of the restriction and select
**Finish**. Adding a key alone keeps the restriction in place. After the
gateway restarts, check the model in Chat before sending a message.
Check the selected model and memory settings before finishing.

**Semantic recall** uses a separate embedding model. Allow the download to use
EmbeddingGemma (about 330 MB by default), or skip it and later configure
`agents.defaults.memorySearch.local.modelPath` with a file. You can also
set `agents.defaults.memorySearch.local.autoDownload` to `true` later.
Skipping keeps the transcript and notes. Semantic indexing needs working
embeddings. Verify recall separately with `bitterbot memory status --deep`.
A configured alternate embedding source can have a different size.

## Scripted installation

Use the exact Ollama tag, LM Studio model key or loaded instance ID. The part
after the first slash is the full model name. Run on the gateway host after downloading the
model and reviewing [security](/gateway/security).

```bash
bitterbot onboard --non-interactive --accept-risk --local-model ollama/qwen3:4b
```

For LM Studio, check the installed key with `lms ls` and any running identifiers
with `lms ps`. This example uses a downloaded Qwen3 4B Instruct model.

```bash
bitterbot onboard --non-interactive --accept-risk --local-model lmstudio/qwen3-4b-instruct-2507
```

The command tests one installed model, restricts inference, leaves tools off
and defers embedding downloads. Add `--local-memory-download` to allow the
separate download. Use `--local-model lmstudio/vendor/model` for an instance
named `vendor/model`. A missing or ambiguous model fails setup. No cloud key
is needed. The existing `--mode` option controls gateway placement.

Without `--install-daemon`, this command verifies chat directly and saves your
selection. It skips the gateway health check because a gateway may not be
running yet. Start it with `bitterbot gateway` and check it with
`bitterbot health`. Repeating the command to change models preserves your
existing gateway authentication and network settings unless you explicitly
change them.

## Connect another server

Use terminal advanced setup for [vLLM](/providers/vllm), llama.cpp, a
different port or an authenticated endpoint. For a compatible server choose
the OpenAI Chat Completions protocol and provide its base URL and exact served
model ID. A bare origin uses `/v1`. Keep any reverse-proxy prefix.
Leave the key blank only for a trusted private server. A manually entered
server is a separate connection and does not establish an on-device restriction.

For example, a manual keyless provider for a server with a 16,384-token window
can be configured as follows. Check the server's real allocation first.
The context value is an operator budget for compatible servers.

```json5
{
  models: {
    providers: {
      myserver: {
        baseUrl: "http://127.0.0.1:8000/v1",
        api: "openai-completions",
        auth: "none",
        localTools: "off",
        models: [
          { id: "vendor/model", name: "My chat model", contextWindow: 16384, maxTokens: 2048 },
        ],
      },
    },
  },
  agents: { defaults: { model: { primary: "myserver/vendor/model" } } },
}
```

Keyless connections accept loopback or private IPv4 addresses, with no
credentials, custom headers, query strings or redirects. With manual endpoints
in Docker, WSL or a VM, loopback may be a different machine. Use a reachable private address
or an authenticated proxy. Keep unauthenticated inference ports off public
networks.

## Troubleshooting

| What you see                        | What to check                                                                                                                                                                                                |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| No server or no eligible models     | Start the local server, check its port and install a chat model. Embedding-only models cannot answer chat. Update the app if it cannot report model details.                                                 |
| Model needs a key                   | Use an authenticated connection in advanced setup.                                                                                                                                                           |
| Context too short                   | Bitterbot needs at least 16,000 tokens. Guided setup tests up to 16,384 and respects a smaller user cap. Increase loaded context or choose another model. Check the compaction reserve on existing installs. |
| LM Studio loaded a short context    | When the model is idle, unload it in LM Studio, then choose **Check again** and select the installed model. For a named instance, reload it with at least 16,384 tokens.                                     |
| LM Studio cannot load the selection | Check free memory and confirm the server supports the native `/api/v1/models` and `/api/v1/models/load` endpoints. Try loading it manually, then repeat setup.                                               |
| Text works but tools are off        | Continue with chat. Check the chat template and tool parser, then repeat setup. The test requires a real call and a correct reply using the tool result.                                                     |
| Model changed or disappeared        | Restart the runtime or reinstall the model. Repeat setup after changing weights. An unavailable pinned model will stop instead of quietly sending a message elsewhere.                                       |
| Settings changed while testing      | Open setup again to review the latest settings. The stale draft cannot replace them.                                                                                                                         |
| Slow or stalled reply               | Check available RAM and GPU memory, unload other models, and try a smaller chat model with enough context. Run `bitterbot doctor` to check the live route.                                                   |

For advanced configuration, see [Ollama](/providers/ollama) and [model providers](/concepts/model-providers).
