import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_ATTACHMENTS, MAX_MESSAGE_BYTES, useAttachmentStore } from "./attachment-store";

const prepareImage = vi.fn();
vi.mock("../lib/image-prepare", async (original) => ({
  ...(await original<typeof import("../lib/image-prepare")>()),
  prepareImage: (file: File) => prepareImage(file),
}));

const file = (name: string, type = "image/png", size = 10) => {
  const f = new File(["x"], name, { type });
  Object.defineProperty(f, "size", { value: size });
  return f;
};
const list = (key = "a") => useAttachmentStore.getState().items[key] ?? [];

beforeEach(() => {
  useAttachmentStore.setState({ items: {} });
  prepareImage.mockReset();
  prepareImage.mockImplementation((f: File) =>
    Promise.resolve({ data: "AAAA", mimeType: f.type, size: f.size }),
  );
});

describe("composer attachments", () => {
  it("prepares an image and holds it for its own conversation only", async () => {
    await useAttachmentStore.getState().add("a", [file("shot.png")]);
    expect(list()).toMatchObject([{ name: "shot.png", status: "ready", image: { data: "AAAA" } }]);
    expect(list("b")).toEqual([]);
  });

  it("says why a file that is not an image was not attached", async () => {
    await useAttachmentStore.getState().add("a", [file("notes.exe", "application/octet-stream")]);
    expect(list()).toMatchObject([{ status: "error", error: expect.stringContaining("PNG") }]);
    expect(prepareImage).not.toHaveBeenCalled();
  });

  it("refuses a file over 25 MB without reading it", async () => {
    await useAttachmentStore
      .getState()
      .add("a", [file("huge.jpg", "image/jpeg", 26 * 1024 * 1024)]);
    expect(list()[0]).toMatchObject({ status: "error", error: "Larger than 25 MB." });
    expect(prepareImage).not.toHaveBeenCalled();
  });

  it("holds at most twenty images", async () => {
    const files = Array.from({ length: MAX_ATTACHMENTS + 1 }, (_, i) => file(`${i}.png`));
    await useAttachmentStore.getState().add("a", files);
    expect(list().filter((a) => a.status === "ready")).toHaveLength(MAX_ATTACHMENTS);
    expect(list().at(-1)).toMatchObject({ status: "error" });
  });

  it("refuses an image that would push the message past what one request carries", async () => {
    const half = MAX_MESSAGE_BYTES / 2;
    await useAttachmentStore
      .getState()
      .add("a", [file("1.png", "image/png", half), file("2.png", "image/png", half)]);
    await useAttachmentStore.getState().add("a", [file("3.png", "image/png", 10)]);
    expect(list().map((a) => a.status)).toEqual(["ready", "ready", "error"]);
    expect(list()[2].error).toMatch(/No room left/);
  });

  it("reports an image that cannot be decoded", async () => {
    prepareImage.mockRejectedValueOnce(new Error("This image could not be read."));
    await useAttachmentStore.getState().add("a", [file("broken.png")]);
    expect(list()[0]).toMatchObject({ status: "error", error: "This image could not be read." });
  });

  it("stays removed when removed while still being prepared", async () => {
    let finish: (v: unknown) => void = () => {};
    prepareImage.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const adding = useAttachmentStore.getState().add("a", [file("slow.png")]);
    expect(list()[0].status).toBe("preparing");
    useAttachmentStore.getState().remove("a", list()[0].id);
    finish({ data: "AAAA", mimeType: "image/png", size: 10 });
    await adding;
    expect(list()).toEqual([]);
  });

  it("takes only what is ready, empties the composer, and can put it back", async () => {
    await useAttachmentStore
      .getState()
      .add("a", [file("ok.png"), file("no.pdf", "application/octet-stream")]);
    const taken = useAttachmentStore.getState().take("a");
    expect(taken.map((a) => a.name)).toEqual(["ok.png"]);
    expect(list()).toEqual([]);
    useAttachmentStore.getState().restore("a", taken);
    expect(list().map((a) => a.name)).toEqual(["ok.png"]);
  });
});
