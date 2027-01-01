---
summary: "Run Bitterbot with Ollama (local LLM runtime)"
read_when:
  - You want to run Bitterbot with local models via Ollama
  - You need Ollama setup and configuration guidance
title: "Ollama"
---

# Ollama

## Quick start

1. Install [Ollama](https://ollama.com/download) on the gateway host and start it.
2. Download a chat model with room for 16,384 context tokens. For example, run `ollama pull qwen3:4b`.
3. Run `bitterbot onboard`, choose **Run a local model**, and select the installed tag. Guided setup uses native `/api/chat` with streaming. It does not require a key, an environment variable or a placeholder.
4. Review the test, memory and tool options. Finish setup and send a message in Chat.

See [local models](/gateway/local-models) for privacy choices, unattended installation and troubleshooting.

## Model discovery (implicit provider)

When you set `OLLAMA_API_KEY` (or an auth profile) and **do not** define `models.providers.ollama`, Bitterbot discovers models from the local Ollama instance at `http://127.0.0.1:11434`:

This older discovery path reads `/api/tags`. Its catalog defaults do not establish the loaded context, tool support or local provenance. Use guided setup to verify these before your first conversation.

To see what models are available:

```bash
ollama list
bitterbot models list
```

To add a new model, simply pull it with Ollama:

```bash
ollama pull mistral
```

The new model will be automatically discovered and available to use.

If you set `models.providers.ollama` explicitly, auto-discovery is skipped and you must define models manually (see below).

## Configuration

### Existing implicit connections

If you already use environment-based discovery, you can keep it. For a new local installation choose **Run a local model** in setup. It needs no environment variables.

### Explicit setup (manual models)

Use explicit config when:

- Ollama runs on another host/port.
- You want to force specific context windows or model lists.
- You want to include models that do not report tool support.

```json5
{
  models: {
    providers: {
      ollama: {
        baseUrl: "http://127.0.0.1:11434",
        auth: "none",
        localTools: "off",
        api: "ollama",
        models: [
          {
            id: "gpt-oss:20b",
            name: "GPT-OSS 20B",
            reasoning: false,
            input: ["text"],
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            contextWindow: 16384,
            maxTokens: 2048,
          },
        ],
      },
    },
  },
}
```

With `auth: "none"` the gateway sends no key. For a different local port, change the base URL above. For an authenticated proxy use its real credentials and omit `auth: "none"`.

### Model selection

Once configured, all your Ollama models are available:

```json5
{
  agents: {
    defaults: {
      model: {
        primary: "ollama/gpt-oss:20b",
        fallbacks: ["ollama/llama3.3", "ollama/qwen2.5-coder:32b"],
      },
    },
  },
}
```

## Advanced

### Reasoning models

Bitterbot marks models as reasoning-capable when Ollama reports `thinking` in `/api/show`:

```bash
ollama pull deepseek-r1:32b
```

### Model Costs

Ollama is free and runs locally, so all model costs are set to $0.

### Streaming Configuration

Bitterbot's Ollama integration uses the **native Ollama API** (`/api/chat`) by default, which fully supports streaming and tool calling simultaneously. No special configuration is needed.

#### Legacy OpenAI-Compatible Mode

For a Chat Completions proxy use `api: "openai-completions"` and a versioned base URL. Use the [manual example](/gateway/local-models#connect-another-server) and confirm streaming support before enabling tools.

### Context windows

Guided setup checks the model metadata, requests a bounded window and verifies the loaded allocation. For manual models, set `contextWindow` and `maxTokens` explicitly.

## Troubleshooting

### Ollama not detected

Check that Ollama is running on the gateway and that the native endpoint responds.

```bash
ollama serve
```

And that the API is accessible:

```bash
curl http://localhost:11434/api/tags
```

### No models available

Guided setup accepts text-only chat models. An embedding-only model or a hosted tag will not appear. If you change installed models, choose **Check again** in setup.

To add models:

```bash
ollama list  # See what's installed
ollama pull gpt-oss:20b  # Pull a tool-capable model
ollama pull llama3.3     # Or another model
```

### Connection refused

Check that Ollama is running on the correct port:

```bash
# Check if Ollama is running
ps aux | grep ollama

# Or restart Ollama
ollama serve
```

## See Also

- [Model Providers](/concepts/model-providers) - Overview of all providers
- [Model Selection](/concepts/models) - How to choose models
- [Configuration](/gateway/configuration) - Full config reference
