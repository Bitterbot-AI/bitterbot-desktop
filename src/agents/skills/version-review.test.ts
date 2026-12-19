import { expect, it } from "vitest";
import { compareDeclarations, declarations } from "./version-review.js";
it("compares declared access without exposing local paths or private hosts", () => {
  const candidate = declarations(
    '---\nname: report\nmetadata: {"bitterbot":{"capabilities":{"shell":true,"network":{"outbound":["private.example"]}}}}\n---\nbody',
  );
  expect(compareDeclarations({ wallet: false, network: { outbound: ["old"] } }, candidate)).toEqual(
    ["shell · default → requested", "wallet · disabled → default", "network · scope changed"],
  );
  expect(compareDeclarations(undefined, undefined)).toEqual([]);
});
