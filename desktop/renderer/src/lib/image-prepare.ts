/**
 * Getting a picked, pasted or dropped image ready for `chat.send`.
 *
 * The gateway takes images as base64 inside the message frame, caps one frame
 * at 8 MiB and one image at 5 MB. A phone photo is larger than that, so big
 * images are scaled down and re-encoded here, before they are sent.
 */

/** Types the gateway keeps and a browser can decode. */
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export const IMAGE_ACCEPT = IMAGE_TYPES.join(",");

/** Largest file a person may pick. It is scaled down before sending. */
export const MAX_SOURCE_BYTES = 25 * 1024 * 1024;
/** Images at or under this size are sent as they are, so screenshots stay sharp. */
export const PASS_THROUGH_BYTES = 1_000_000;
/** What a re-encoded image is brought under. */
export const TARGET_BYTES = 1_200_000;

/** Longest edge and JPEG quality, tried in order until the result fits. */
const STEPS: Array<{ edge: number; quality: number }> = [
  { edge: 2048, quality: 0.85 },
  { edge: 2048, quality: 0.7 },
  { edge: 1536, quality: 0.7 },
  { edge: 1024, quality: 0.7 },
];

export interface PreparedImage {
  /** Base64, without a `data:` prefix. */
  data: string;
  mimeType: string;
  /** Bytes after preparation. */
  size: number;
}

export function isSupportedImage(file: { type: string }): boolean {
  return (IMAGE_TYPES as readonly string[]).includes(file.type);
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("error", () =>
      reject(reader.error ?? new Error("could not read the file")),
    );
    reader.addEventListener("load", () => {
      const url = typeof reader.result === "string" ? reader.result : "";
      resolve(url.slice(url.indexOf(",") + 1));
    });
    reader.readAsDataURL(blob);
  });
}

async function encode(bitmap: ImageBitmap, edge: number, quality: number): Promise<Blob | null> {
  const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  // JPEG has no transparency; put a transparent image on white, not black.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

/**
 * Small images pass through untouched. Larger ones become a JPEG no longer
 * than 2048px on a side, stepped down until under {@link TARGET_BYTES}.
 * Throws when the image cannot be decoded or will not fit.
 */
export async function prepareImage(file: File): Promise<PreparedImage> {
  if (file.size <= PASS_THROUGH_BYTES) {
    return { data: await toBase64(file), mimeType: file.type, size: file.size };
  }
  if (typeof createImageBitmap !== "function") {
    throw new Error("This image is too large to send.");
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This image could not be read.");
  }
  try {
    for (const step of STEPS) {
      const blob = await encode(bitmap, step.edge, step.quality);
      if (blob && blob.size <= TARGET_BYTES) {
        return { data: await toBase64(blob), mimeType: "image/jpeg", size: blob.size };
      }
    }
  } finally {
    bitmap.close();
  }
  throw new Error("This image is too large to send.");
}
