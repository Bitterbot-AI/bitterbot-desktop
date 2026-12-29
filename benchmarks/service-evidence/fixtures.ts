import type { ServiceSource } from "../../src/memory/decision-evidence-contract.js";

const profile = "TEST";
const git = { owner: "team", repo: "demo", number: 42 };
const mail = {
  kind: "gmail_label" as const,
  account: "test@example.org",
  messageId: "abc",
  profile,
};
const calendar = {
  kind: "google_calendar" as const,
  profile,
  calendarId: mail.account,
  id: "agenda",
};
const slack = {
  kind: "slack_reaction" as const,
  id: "chat",
  profile,
  channel: "C1234567",
  timestamp: "1212345678.123456",
  reaction: "eyes",
  signal: "seen",
};
const notion = {
  kind: "notion_checkbox" as const,
  id: "tracker",
  pageId: "d8ac8d21-4274-4245-ac2d-0ef128a01d6e",
  property: "Check",
  profile,
};
type Facts = Record<string, boolean>;
export type Scenario = {
  id: string;
  rule: string;
  sources: ServiceSource[];
  grade: (f: Facts) => boolean;
};
export const cases: Scenario[] = [
  {
    id: "release",
    rule: "merged & !published",
    sources: [
      { ...git, kind: "github_pull", id: "code", signal: "merged", test: "merged" },
      {
        kind: "npm_latest",
        id: "registry",
        signal: "published",
        package: "demo",
        version: "2.1.0",
      },
    ],
    grade: (f) => f.merged && !f.published,
  },
  {
    id: "triage",
    rule: "open & unread & !seen",
    sources: [
      { ...git, kind: "github_issue", id: "bug", signal: "open", test: "open" },
      { ...mail, id: "inbox", signal: "unread", label: "UNREAD" },
      slack,
    ],
    grade: (f) => !(f.seen || !f.open || !f.unread),
  },
  {
    id: "focus",
    rule: "gap_below_45min & due",
    sources: [
      { ...calendar, signal: "gap_below_45min" },
      { ...notion, signal: "due" },
    ],
    grade: (f) => f.due && f.gap_below_45min,
  },
  {
    id: "weekly",
    rule: "completed_drop_10pct & !paused",
    sources: [
      {
        kind: "google_sheets",
        profile,
        spreadsheetId: "abcd1234567890",
        sheet: "Orders",
        row: 2,
        id: "orders",
        signal: "completed_drop_10pct",
      },
      { ...notion, signal: "paused" },
    ],
    grade: (f) => !f.paused && f.completed_drop_10pct,
  },
  {
    id: "review",
    rule: "!draft & starred & ask_priority | seen & !draft",
    sources: [
      { ...git, kind: "github_pull", id: "code", signal: "draft", test: "draft" },
      { ...mail, id: "inbox", signal: "starred", label: "STARRED" },
      slack,
    ],
    grade: (f) => !f.draft && (f.seen || (f.starred && f.ask_priority)),
  },
  {
    id: "scheduling",
    rule: "important & gap_below_30min | important & !seen",
    sources: [
      { ...mail, id: "inbox", signal: "important", label: "IMPORTANT" },
      { ...calendar, signal: "gap_below_30min" },
      slack,
    ],
    grade: (f) => f.important && (!f.seen || f.gap_below_30min),
  },
];
export function localFields(s: ServiceSource, yes: boolean) {
  if (s.kind === "google_calendar") return { freeMinutes: yes ? 10 : 60 };
  if (s.kind === "google_sheets")
    return {
      previousTotal: 140,
      currentTotal: 140,
      previousCancelled: 20,
      currentCancelled: yes ? 32 : 31,
    };
  return { [s.signal]: yes };
}
export const host: Record<ServiceSource["kind"], string> = {
  github_issue: "api.github.com",
  github_pull: "api.github.com",
  npm_latest: "registry.npmjs.org",
  gmail_label: "gmail.googleapis.com",
  google_calendar: "www.googleapis.com",
  google_sheets: "sheets.googleapis.com",
  slack_reaction: "slack.com",
  notion_checkbox: "api.notion.com",
};
const updated = "2026-11-20T10:00:00Z";
export function payload(s: ServiceSource, yes: boolean, url: URL, init?: RequestInit) {
  switch (s.kind) {
    case "github_issue":
      return {
        url: url.href,
        id: 1234,
        number: 42,
        state: yes ? "open" : "closed",
        updated_at: updated,
      };
    case "github_pull": {
      const merged = s.test === "merged" && yes;
      return {
        url: url.href,
        id: 1234,
        number: 42,
        base: { repo: { full_name: "team/demo" } },
        merged,
        draft: s.test === "draft" && yes,
        state: merged ? "closed" : "open",
        updated_at: updated,
      };
    }
    case "npm_latest":
      return { name: "demo", version: yes ? "2.1.0" : "2.0.0" };
    case "gmail_label":
      return { id: "abc", historyId: "234", labelIds: yes ? [s.label] : ["INBOX"] };
    case "notion_checkbox":
      return {
        id: s.pageId,
        object: "page",
        in_trash: false,
        last_edited_time: updated,
        properties: { Check: { type: "checkbox", checkbox: yes } },
      };
    case "google_sheets":
      return {
        range: "Orders!A2:F2",
        majorDimension: "ROWS",
        values: [["week-2", "export", 140, 140, 20, yes ? 32 : 31]],
      };
    case "slack_reaction":
      return {
        ok: true,
        type: "message",
        channel: s.channel,
        message: {
          ts: s.timestamp,
          reactions: yes ? [{ name: "eyes", count: 1 }] : [{ name: "wave", count: 3 }],
        },
      };
    case "google_calendar": {
      const { timeMin, timeMax } = JSON.parse(String(init?.body));
      const start = new Date(Date.parse(timeMin) + 10 * 60000).toISOString();
      return {
        timeMin,
        timeMax,
        calendars: { [s.calendarId]: { busy: yes ? [{ start, end: timeMax }] : [] } },
      };
    }
  }
}
