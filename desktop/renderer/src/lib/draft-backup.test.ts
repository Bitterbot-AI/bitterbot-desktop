import { webcrypto } from "node:crypto";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { createDraftBackup } from "./draft-backup";

beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  localStorage.clear();
});
const backup = async (url = "wss://one", credential = "first") =>
  (await createDraftBackup(url, credential, localStorage))!;
it("requires explicit opt-in and binds saved text to the URL and credential", async () => {
  const a = await backup();
  await a.save("client-abc", "My private note");
  expect(localStorage.length).toBe(0);
  a.setEnabled(true);
  await a.save("client-abc", "My private note");
  expect(JSON.stringify(localStorage)).not.toMatch(/private note|client-abc|first/);
  expect((await backup("wss://two")).enabled()).toBe(false);
  expect((await backup("wss://one", "second")).enabled()).toBe(false);
  expect(await (await backup()).load()).toEqual([
    [expect.any(Number), "client-abc", "My private note"],
  ]);
  await a.save("client-abc", "");
  expect(await (await backup()).load()).toEqual([]);
});
it("keeps the latest edit and cancels pending writes on opt-out", async () => {
  const a = await backup();
  a.setEnabled(true);
  await Promise.all([a.save("chat", "one"), a.save("chat", "two")]);
  expect((await (await backup()).load())[0]?.[2]).toBe("two");
  const pending = a.save("other", "still open");
  a.setEnabled(false);
  await pending;
  expect(localStorage.length).toBe(0);
});
it("drops corrupt and expired entries without losing current drafts", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const a = await backup();
  a.setEnabled(true);
  await a.save("first", "old");
  vi.setSystemTime(Date.now() + 86400001);
  localStorage.setItem(a.scope + ":corrupt", "invalid");
  await a.save("second", "recent");
  expect(await (await backup()).load()).toEqual([[expect.any(Number), "second", "recent"]]);
  expect(localStorage.length).toBe(2);
});
it("does not create an anonymous backup", async () => {
  expect(await createDraftBackup("ws://local", "", localStorage)).toBeNull();
});
it("restores the restrictive mode together with a protected draft", async () => {
  const a = await backup();
  a.setEnabled(true);
  await a.save("project", "Please revise", true);
  expect(await (await backup()).load()).toEqual([
    [expect.any(Number), "project", "Please revise", true],
  ]);
});
