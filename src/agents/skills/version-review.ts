import { parseFrontmatter, resolveBitterbotMetadata } from "./frontmatter.js";
import type { SkillCapabilitiesDeclaration } from "./types.js";
export function declarations(markdown: string) {
  try {
    return resolveBitterbotMetadata(parseFrontmatter(markdown))?.capabilities;
  } catch {
    return undefined;
  }
}
export function compareDeclarations(
  previous: SkillCapabilitiesDeclaration | undefined,
  next: SkillCapabilitiesDeclaration | undefined,
) {
  const changes: string[] = [];
  for (const key of ["shell", "wallet", "process", "network", "fs"] as const) {
    const from = previous?.[key],
      to = next?.[key];
    const label = (v: typeof from) =>
      v === true ? "requested" : v === false ? "disabled" : v === undefined ? "default" : "scoped";
    if (JSON.stringify(from) !== JSON.stringify(to))
      changes.push(
        key +
          " · " +
          (label(from) === label(to) ? "scope changed" : label(from) + " → " + label(to)),
      );
  }
  return changes;
}
