// The gateway credential is already stored by the app. This protects against
// accidental disclosure in storage dumps, not someone controlling the browser.
const encoder = new TextEncoder();
const prefix = "bitterbot:drafts:v1:";
const lifetime = 24 * 60 * 60 * 1000;

function encode(bytes: Uint8Array) {
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192)
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(raw);
}
function decode(s: string) {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

export async function createDraftBackup(url: string, token: string, storage: Storage) {
  if (!token || !globalThis.crypto?.subtle) return null;
  const material = await crypto.subtle.importKey("raw", encoder.encode(token), "HKDF", false, [
    "deriveKey",
  ]);
  const params = { name: "HKDF", hash: "SHA-256", salt: encoder.encode(url) };
  const key = await crypto.subtle.deriveKey(
    { ...params, info: encoder.encode(prefix + "content") },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const labels = await crypto.subtle.deriveKey(
    { ...params, info: encoder.encode(prefix + "labels") },
    material,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const label = async (s: string) =>
    encode(new Uint8Array(await crypto.subtle.sign("HMAC", labels, encoder.encode(s))));
  const scope = prefix + (await label("gateway"));
  const entries = () => Object.keys(storage).filter((k) => k.startsWith(scope + ":"));
  const revisions = new Map<string, number>();
  let generation = 0;
  const enabled = () => storage.getItem(scope) === "on";
  const setEnabled = (on: boolean) => {
    generation++;
    if (on) storage.setItem(scope, "on");
    else {
      storage.removeItem(scope);
      for (const k of entries()) storage.removeItem(k);
    }
  };
  const save = async (session: string, text: string, draftOnly = false) => {
    if (!enabled()) return;
    const epoch = generation;
    const revision = (revisions.get(session) ?? 0) + 1;
    revisions.set(session, revision);
    const valid = () => epoch === generation && revisions.get(session) === revision && enabled();
    const name = scope + ":" + (await label("session:" + session));
    if (!valid()) return;
    if (!text || text.length > 64000) {
      storage.removeItem(name);
      if (text) throw new Error("Draft too large");
      return;
    }
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = encoder.encode(JSON.stringify([Date.now(), session, text, draftOnly]));
    const encrypted = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: encoder.encode(name) },
      key,
      data,
    );
    if (valid()) storage.setItem(name, encode(iv) + "." + encode(new Uint8Array(encrypted)));
  };
  const load = async () => {
    const epoch = generation;
    const result: [number, string, string, true?][] = [];
    if (!enabled()) return result;
    for (const name of entries()) {
      const value = storage.getItem(name);
      if (!value) continue;
      try {
        const [iv, content] = value.split(".");
        const plaintext = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: decode(iv), additionalData: encoder.encode(name) },
          key,
          decode(content),
        );
        const [at, session, text, draftOnly] = JSON.parse(new TextDecoder().decode(plaintext));
        if (
          typeof at !== "number" ||
          typeof session !== "string" ||
          typeof text !== "string" ||
          at > Date.now() ||
          Date.now() - at >= lifetime
        )
          throw new Error("Expired");
        if (!revisions.has(session))
          result.push(draftOnly ? [at, session, text, true] : [at, session, text]);
      } catch {
        if (storage.getItem(name) === value) storage.removeItem(name);
      }
    }
    return epoch === generation && enabled() ? result.sort((a, b) => a[0] - b[0]).slice(-50) : [];
  };
  return { scope, enabled, setEnabled, save, load };
}
