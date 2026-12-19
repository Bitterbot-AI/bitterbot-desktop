import { generateKeyPairSync, sign } from "node:crypto";
import { guestProofText } from "./guest-decisions.js";

export function guestBrowser(link: string) {
  const token = link.split("#")[1]!;
  const { id } = JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString()) as {
    id: string;
  };
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const browser = publicKey.export({ format: "der", type: "spki" }).toString("base64url");
  return (op: string, binding = "", choice = -2, name = "") => {
    const p = { id, browser, stamp: Date.now(), binding, choice, name, signature: "" };
    p.signature = sign("sha256", Buffer.from(guestProofText(op, p)), {
      key: privateKey,
      dsaEncoding: "ieee-p1363",
    }).toString("base64url");
    return { ...p, token };
  };
}
