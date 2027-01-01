/** Inspect the offline candidate. This command neither loads a wallet nor contacts an RPC. */
import { readFile } from "node:fs/promises";
import { checkBasePlan } from "../src/infra/soapbox-base.js";

if (process.argv.length !== 3)
  throw Error("Usage: node --import tsx scripts/soapbox-check-base-plan.ts PLAN.json");
const plan = checkBasePlan(JSON.parse(await readFile(process.argv[2], "utf8")));
console.log(
  JSON.stringify(
    {
      ...plan,
      mainnet_enabled: false,
      review: "Structure and policy only. Independently reproduce both bytecode hashes.",
    },
    null,
    2,
  ),
);
