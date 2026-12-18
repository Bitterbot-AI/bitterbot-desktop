import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { readArtifact, useArtifactStore } from "../../stores/artifact-store";
import { useChatStore } from "../../stores/chat-store";
import { ArtifactPanel } from "./ArtifactPanel";

function card(version: number) {
  return readArtifact(
    JSON.stringify({
      ok: true,
      artifactId: "demo",
      version,
      title: "Report " + version,
      type: "html",
      revision: String(version).repeat(64),
    }),
  )!;
}
it("does not manufacture proof from arguments or unsuccessful writes", () => {
  expect(readArtifact('{"identifier":"demo","content":"updated"}')).toBeUndefined();
  expect(readArtifact('{"artifactId":"demo","ok":true}')).toBeUndefined();
  expect(readArtifact("updated!")).toBeUndefined();
});
it("replaces stale frames, pins history and uses one URL for all actions", async () => {
  const navigation = (
    window as unknown as {
      happyDOM: { settings: { navigation: { disableChildFrameNavigation: boolean } } };
    }
  ).happyDOM.settings.navigation;
  const previous = navigation.disableChildFrameNavigation;
  navigation.disableChildFrameNavigation = true;
  vi.useFakeTimers();
  const store = useArtifactStore.getState();
  store.clearArtifacts();
  store.upsertArtifact(card(1));
  store.openArtifact("demo");
  render(<ArtifactPanel />);
  const first = screen.getByTitle("Artifact: demo") as HTMLIFrameElement;
  const old = first.src;
  act(() =>
    useChatStore.setState({
      messages: [{ id: "attempt", role: "assistant", content: "Updated!", timestamp: 1 }],
    }),
  );
  expect(screen.getByText(/No new save/)).toBeTruthy();
  expect((screen.getByTitle("Artifact: demo") as HTMLIFrameElement).src).toBe(old);
  act(() => {
    store.upsertArtifact(card(2));
    store.upsertArtifact(card(1));
  });
  const next = screen.getByTitle("Artifact: demo") as HTMLIFrameElement;
  expect(next).not.toBe(first);
  expect(next.src).toContain("/revisions/demo/2/" + card(2).revision);
  expect(screen.getByText("Report 2")).toBeTruthy();
  expect(next.getAttribute("sandbox")).toBe("allow-scripts allow-forms");
  const copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  try {
    fireEvent.click(screen.getByText("Copy link"));
    fireEvent.click(screen.getByText("Download"));
    expect(copy).toHaveBeenCalledWith(next.src);
    expect((download.mock.contexts[0] as HTMLAnchorElement).href).toBe(next.src);
    act(() => vi.advanceTimersByTime(15001));
    fireEvent.click(screen.getByText("Retry preview"));
    expect(screen.getByTitle("Artifact: demo")).not.toBe(next);
    act(() => store.openArtifact("demo", card(1)));
    expect((screen.getByTitle("Artifact: demo") as HTMLIFrameElement).src).toBe(old);
  } finally {
    copy.mockRestore();
    download.mockRestore();
    vi.useRealTimers();
    navigation.disableChildFrameNavigation = previous;
  }
});
