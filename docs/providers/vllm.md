---
summary: "Run Bitterbot with vLLM (OpenAI-compatible local server)"
read_when:
  - You want to run Bitterbot against a local vLLM server
  - You want OpenAI-compatible /v1 endpoints with your own models
title: "vLLM"
---

# vLLM

vLLM can serve open-source (and some custom) models via an **OpenAI-compatible** HTTP API. Bitterbot can connect to vLLM using the `openai-completions` API.

## Quick start

Start the compatible server, then run `bitterbot onboard --no-browser` and select advanced setup. Choose vLLM and enter the base URL (usually `http://127.0.0.1:8000/v1`) and the full served model ID. Leave the key blank for an unauthenticated private server. A protected server needs its real key.

Check that the served context is at least 16,384 tokens, then test chat. Manual keyless setup starts with tools off. See [local models](/gateway/local-models) for the explicit configuration and the distinction between a private endpoint and a local restriction.

## Model discovery (implicit provider)

When `VLLM_API_KEY` is set (or an auth profile exists) and you **do not** define `models.providers.vllm`, Bitterbot will query:

- `GET http://127.0.0.1:8000/v1/models`

…and convert the returned IDs into model entries.

If you set `models.providers.vllm` explicitly, auto-discovery is skipped and you must define models manually.

## Explicit configuration (manual models)

Use explicit config when:

- vLLM runs on a different host/port.
- You want to pin `contextWindow`/`maxTokens` values.
- Your server requires a real API key (or you want to control headers).

```json5
{
  models: {
    providers: {
      vllm: {
        baseUrl: "http://127.0.0.1:8000/v1",
        apiKey: "${VLLM_API_KEY}",
        api: "openai-completions",
        models: [
          {
            id: "your-model-id",
            name: "Local vLLM Model",
            reasoning: false,
            input: ["text"],
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            contextWindow: 128000,
            maxTokens: 8192,
          },
        ],
      },
    },
  },
}
```

## Troubleshooting

- Check the server is reachable:

```bash
curl http://127.0.0.1:8000/v1/models
```

- If requests fail with auth errors, set a real `VLLM_API_KEY` that matches your server configuration, or configure the provider explicitly under `models.providers.vllm`.
