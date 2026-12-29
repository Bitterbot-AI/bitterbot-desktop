import { createHash } from "node:crypto";
import { z } from "zod";
import { fetchWithSsrFGuard, type GuardedFetchOptions } from "../infra/net/fetch-guard.js";
import { readResponseWithLimit } from "../media/read-response-with-limit.js";
import type { Observation } from "./counterfactual-learning.js";
import type { EvidenceBinding, ServiceSource } from "./decision-evidence-contract.js";

/** Trusted dependencies supplied by the host or a test, never by the agent. */
export type ServiceOptions = Pick<GuardedFetchOptions, "fetchImpl" | "lookupFn"> & {
  env?: Readonly<Record<string, string | undefined>>;
};
export type ServiceFailure =
  | "stale"
  | "credentials"
  | "access-denied"
  | "rate-limited"
  | "unsupported-response"
  | "provider-unavailable";
export class ServiceReadError extends Error {
  constructor(readonly status: ServiceFailure) {
    super(status);
    this.name = "ServiceReadError";
  }
}
function invalid(): never {
  throw new ServiceReadError("unsupported-response");
}

const hosts = [
  "api.github.com",
  "registry.npmjs.org",
  "gmail.googleapis.com",
  "www.googleapis.com",
  "sheets.googleapis.com",
  "slack.com",
  "api.notion.com",
  "oauth2.googleapis.com",
];
const timestamp = z.string().datetime({ offset: true });
const count = z.number().int().nonnegative().safe();
const encoded = encodeURIComponent;
type Receipt = { observedAt: number; maxAgeSeconds: number };
type JsonRequest = {
  token?: string;
  headers?: Record<string, string>;
  body?: string;
  receipt?: Receipt;
};

async function jsonRequest(
  url: string,
  request: JsonRequest,
  options: ServiceOptions,
  signal?: AbortSignal,
): Promise<unknown> {
  signal?.throwIfAborted();
  const headers: Record<string, string> = {
    "User-Agent": "Bitterbot-evidence/1.0",
    Accept: "application/json",
    "Cache-Control": "no-cache",
    ...request.headers,
  };
  if (request.token) headers.Authorization = "Bearer " + request.token;
  const { response, release } = await fetchWithSsrFGuard({
    url,
    signal,
    timeoutMs: 4000,
    maxRedirects: 0,
    policy: { hostnameAllowlist: hosts },
    auditContext: "decision-evidence",
    auditOriginOnly: true,
    fetchImpl: options.fetchImpl,
    lookupFn: options.lookupFn,
    init: {
      method: request.body ? "POST" : "GET",
      headers,
      body: request.body,
      credentials: "omit",
      cache: "no-store",
    },
  });
  try {
    if (
      response.status === 429 ||
      (response.headers.get("x-ratelimit-remaining") === "0" && response.status === 403)
    )
      throw new ServiceReadError("rate-limited");
    if (response.status === 401 || response.status === 403)
      throw new ServiceReadError("access-denied");
    if (response.status !== 200) throw new ServiceReadError("provider-unavailable");
    const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (!mime || !(mime === "application/json" || mime.endsWith("+json"))) invalid();
    const age = Number(response.headers.get("age") ?? 0);
    const advertised = /(?:^|,)\s*max-age=(\d+)/i.exec(response.headers.get("cache-control") ?? "");
    if (
      !Number.isSafeInteger(age) ||
      age < 0 ||
      age > (request.receipt?.maxAgeSeconds ?? 30) ||
      (advertised && age > Number(advertised[1]))
    )
      throw new ServiceReadError("stale");
    if (request.receipt) request.receipt.observedAt = Date.now() - age * 1000;
    const bytes = await readResponseWithLimit(response, 256 * 1024);
    signal?.throwIfAborted();
    try {
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      invalid();
    }
  } finally {
    if (!response.bodyUsed) await response.body?.cancel().catch(() => {});
    await release();
  }
}

function provider(source: ServiceSource) {
  if (source.kind === "github_issue" || source.kind === "github_pull") return "GITHUB";
  if (source.kind === "notion_checkbox") return "NOTION";
  if (source.kind === "slack_reaction") return "SLACK";
  return "GOOGLE";
}

/** Credentials are scoped to one invocation. OAuth refresh is optional and
 * never runs during background dreams or when the source proves irrelevant. */
async function credential(
  source: ServiceSource,
  options: ServiceOptions,
  cache: Map<string, string>,
  signal?: AbortSignal,
) {
  if (source.kind === "npm_latest" || !source.profile) return undefined;
  const name = provider(source);
  const prefix = "BITTERBOT_EVIDENCE_" + name + "_" + source.profile + "_";
  const env = options.env ?? process.env;
  const token = env[prefix + "TOKEN"]?.trim();
  if (token) return token;
  if (name === "GOOGLE") {
    const refresh = env[prefix + "REFRESH_TOKEN"];
    const client = env[prefix + "CLIENT_ID"];
    const secret = env[prefix + "CLIENT_SECRET"];
    if (refresh && client && secret) {
      const cached = cache.get(prefix);
      if (cached) return cached;
      const reply = await jsonRequest(
        "https://oauth2.googleapis.com/token",
        {
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: client,
            client_secret: secret,
            refresh_token: refresh,
            grant_type: "refresh_token",
          }).toString(),
        },
        options,
        signal,
      );
      const data = z
        .object({
          token_type: z.literal("Bearer"),
          access_token: z.string().min(1),
          expires_in: z.number().positive(),
        })
        .parse(reply);
      signal?.throwIfAborted();
      cache.set(prefix, data.access_token);
      return data.access_token;
    }
  }
  throw new ServiceReadError("credentials");
}

type Projection = {
  observations: Observation;
  revision?: string;
  caseId?: string;
  batchId?: string;
};
async function project(
  s: ServiceSource,
  anchor: number,
  receipt: Receipt,
  token: string | undefined,
  options: ServiceOptions,
  signal?: AbortSignal,
): Promise<Projection> {
  const query = (url: string, init: JsonRequest = {}) =>
    jsonRequest(url, { ...init, token, receipt }, options, signal);
  const boolean = (value: boolean, revision?: string) => ({
    observations: { [s.signal]: value },
    revision,
  });
  switch (s.kind) {
    case "github_issue":
    case "github_pull": {
      const repo = s.owner + "/" + s.repo;
      const base = "https://api.github.com/repos/" + repo;
      const url = base + (s.kind === "github_issue" ? "/issues/" : "/pulls/") + s.number;
      const raw = await query(url, {
        headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2026-03-10" },
      });
      const item = z
        .object({
          number: z.literal(s.number),
          state: z.enum(["open", "closed"]),
          updated_at: timestamp,
          id: count,
          url: z.string(),
        })
        .parse(raw);
      if (item.url.toLowerCase() !== url.toLowerCase()) invalid();
      const rev = item.id + "-" + item.updated_at;
      if (s.kind === "github_issue") {
        // The issues API also returns pull requests.
        if (!raw || typeof raw !== "object" || Object.hasOwn(raw, "pull_request")) invalid();
        return boolean(item.state === s.test, rev);
      }
      const pr = z
        .object({
          merged: z.boolean(),
          draft: z.boolean(),
          base: z.object({ repo: z.object({ full_name: z.string() }) }),
        })
        .parse(raw);
      if (
        pr.base.repo.full_name.toLowerCase() !== repo.toLowerCase() ||
        (pr.merged && item.state !== "closed")
      )
        invalid();
      return boolean(
        s.test === "merged" ? pr.merged : s.test === "draft" ? pr.draft : item.state === "open",
        rev,
      );
    }
    case "npm_latest": {
      const raw = await query(
        "https://registry.npmjs.org/" + s.package.replace("/", "%2f") + "/latest",
      );
      const pkg = z
        .object({
          name: z.literal(s.package),
          version: z.string().regex(/^\d+\.\d+\.\d+(?:[-+][0-9a-zA-Z.+-]+)?$/),
        })
        .parse(raw);
      return boolean(pkg.version === s.version, pkg.version);
    }
    case "gmail_label": {
      const raw = await query(
        "https://gmail.googleapis.com/gmail/v1/users/" +
          encoded(s.account) +
          "/messages/" +
          s.messageId +
          "?format=metadata&fields=id,labelIds,historyId",
      );
      const email = z
        .object({
          id: z.literal(s.messageId),
          historyId: z.string().regex(/^\d+$/),
          labelIds: z.array(z.string()),
        })
        .parse(raw);
      return boolean(email.labelIds.includes(s.label), email.historyId);
    }
    case "google_calendar": {
      const minutes = Number(/^gap_below_(\d+)min$/.exec(s.signal)?.[1]);
      const end = anchor + minutes * 60_000;
      const body = JSON.stringify({
        timeMin: new Date(anchor).toISOString(),
        timeMax: new Date(end).toISOString(),
        items: [{ id: s.calendarId }],
      });
      const raw = await query("https://www.googleapis.com/calendar/v3/freeBusy", {
        headers: { "Content-Type": "application/json" },
        body,
      });
      const data = z
        .object({
          timeMin: timestamp,
          timeMax: timestamp,
          calendars: z.record(z.string(), z.unknown()),
        })
        .parse(raw);
      if (Date.parse(data.timeMin) !== anchor || Date.parse(data.timeMax) !== end) invalid();
      const cal = z
        .object({
          errors: z.array(z.unknown()).max(0).optional(),
          busy: z.array(z.object({ start: timestamp, end: timestamp })),
        })
        .parse(data.calendars[s.calendarId]);
      let until = end;
      for (const interval of cal.busy) {
        const a = Date.parse(interval.start),
          b = Date.parse(interval.end);
        if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) invalid();
        if (b > anchor && a < end) until = Math.min(until, Math.max(anchor, a));
      }
      // Only the first free interval inside the configured horizon is known.
      return {
        observations: { freeMinutes: Math.floor((until - anchor) / 60_000) },
        revision: anchor + "-" + until,
      };
    }
    case "google_sheets": {
      const completed = s.signal.startsWith("completed_drop_");
      const total = s.signal.startsWith("total_drop_");
      const range =
        "'" + s.sheet + "'!A" + s.row + ":" + (completed ? "F" : total ? "D" : "C") + s.row;
      const raw = await query(
        "https://sheets.googleapis.com/v4/spreadsheets/" +
          s.spreadsheetId +
          "/values/" +
          encoded(range) +
          "?majorDimension=ROWS&valueRenderOption=UNFORMATTED_VALUE",
      );
      const sheet = z
        .object({
          range: z.string(),
          majorDimension: z.literal("ROWS"),
          values: z.array(z.array(z.unknown())).length(1),
        })
        .parse(raw);
      if (sheet.range !== range && sheet.range !== range.replaceAll("'", "")) invalid();
      const [caseId, batchId, ...cells] = sheet.values[0];
      if (
        typeof caseId !== "string" ||
        typeof batchId !== "string" ||
        cells.length !== (completed ? 4 : total ? 2 : 1)
      )
        invalid();
      const observations: Observation = {};
      if (completed || total) {
        observations.previousTotal = count.parse(cells[0]);
        observations.currentTotal = count.parse(cells[1]);
        if (completed) {
          observations.previousCancelled = count.parse(cells[2]);
          observations.currentCancelled = count.parse(cells[3]);
        }
      } else observations[s.signal] = z.boolean().parse(cells[0]);
      return { observations, caseId, batchId };
    }
    case "slack_reaction": {
      const raw = await query(
        "https://slack.com/api/reactions.get?" +
          new URLSearchParams({
            channel: s.channel,
            timestamp: s.timestamp,
            full: "true",
          }),
      );
      const data = z
        .object({
          ok: z.literal(true),
          type: z.literal("message"),
          channel: z.literal(s.channel),
          message: z.object({
            ts: z.literal(s.timestamp),
            reactions: z.array(z.object({ name: z.string(), count })),
          }),
        })
        .parse(raw);
      const matches = data.message.reactions.filter((r) => r.name === s.reaction);
      if (matches.length > 1) invalid();
      const n = matches[0]?.count ?? 0;
      return boolean(n > 0, String(n));
    }
    case "notion_checkbox": {
      const raw = await query("https://api.notion.com/v1/pages/" + s.pageId, {
        headers: { "Notion-Version": "2026-03-11" },
      });
      const page = z
        .object({
          object: z.literal("page"),
          id: z.string().uuid(),
          in_trash: z.literal(false),
          last_edited_time: timestamp,
          properties: z.record(z.string(), z.unknown()),
        })
        .parse(raw);
      if (
        page.id.toLowerCase() !== s.pageId.toLowerCase() ||
        !Object.hasOwn(page.properties, s.property)
      )
        invalid();
      const prop = z
        .object({ type: z.literal("checkbox"), checkbox: z.boolean() })
        .parse(page.properties[s.property]);
      return boolean(prop.checkbox, page.last_edited_time);
    }
  }
}

export function createServiceReader(binding: EvidenceBinding, options: ServiceOptions = {}) {
  const anchor = Math.floor(Date.now() / 1000) * 1000;
  const cache = new Map<string, string>();
  return async (source: ServiceSource, signal?: AbortSignal) => {
    try {
      const token = await credential(source, options, cache, signal);
      const receipt = {
        observedAt: 0,
        maxAgeSeconds: source.kind === "npm_latest" ? (source.maxAgeSeconds ?? 30) : 30,
      };
      const { observations, revision, caseId, batchId } = await project(
        source,
        anchor,
        receipt,
        token,
        options,
        signal,
      );
      const version = createHash("sha256")
        .update(JSON.stringify([source, revision, observations]))
        .digest("hex");
      return {
        agentId: binding.agentId,
        key: binding.key,
        sourceId: source.id,
        observedAt: receipt.observedAt,
        version,
        caseId,
        batchId,
        observations,
      };
    } catch (error) {
      if (error instanceof ServiceReadError) throw error;
      // Never surface raw HTTP errors, response text or configuration values.
      throw new ServiceReadError(
        error instanceof z.ZodError ? "unsupported-response" : "provider-unavailable",
      );
    }
  };
}
