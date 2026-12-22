// Run from the checkout root. Deliberately offline, including in CI.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { format } from "oxfmt";
import { detectLauncherPlatform, MIN_GLIBC } from "../src/launcher/platform.js";
import { LAUNCHER_NODE_ENGINE } from "./npm-package.js";

export const snapshot = "docs/audits/2026-12-21-first-ten-days/release.json";
export const guide = "docs/start/install-script.md";
type Release = {
  tag: string;
  url: string;
  assets: { name: string; size: number; digest: string }[];
};
const hosts = [
  ["darwin", "arm64", "macOS · Apple silicon"],
  ["darwin", "x64", "macOS · Intel"],
  ["linux", "arm64", "Linux · arm64"],
  ["linux", "x64", "Linux · x64"],
] as const;

export function supportTable(release: Release) {
  const { tag, url, assets } = release;
  if (
    !/^v\d+\.\d+\.\d+$/.test(tag) ||
    url !== "https://github.com/Bitterbot-AI/bitterbot-desktop/releases/tag/" + tag
  )
    throw Error("Expected a stable Bitterbot release");
  function requireAsset(name: string) {
    const matches = assets.filter((a) => a.name === name);
    const asset = matches[0];
    if (
      matches.length !== 1 ||
      !Number.isSafeInteger(asset.size) ||
      asset.size <= 0 ||
      !/^sha256:[a-f0-9]{64}$/.test(asset.digest)
    )
      throw Error("Invalid or missing asset " + name);
    return asset;
  }
  for (const file of [
    "install.sh",
    "install.ps1",
    "checksums.txt",
    "checksums.txt.minisig",
    "docker-compose.yml",
  ])
    requireAsset(file);
  const libc = MIN_GLIBC.join(".");
  const rows = hosts.map(([platform, arch, label]) => {
    const result = detectLauncherPlatform({
      platform,
      arch,
      glibcVersion: () => libc,
      isMusl: () => false,
      isRosetta: () => false,
    });
    if (!result.ok) throw Error(result.message);
    const stem = "bitterbot-" + tag.slice(1) + "-" + result.platformId;
    requireAsset(stem + ".manifest.json");
    const archive = requireAsset(stem + ".tar.gz");
    return (
      "| " +
      label +
      " | " +
      (platform === "linux" ? "glibc " + libc + "+" : "Native archive") +
      " | " +
      (archive.size / 1e6).toFixed(1) +
      " MB |"
    );
  });
  return [
    "<!-- release-support:start -->",
    "Published archives for [" +
      tag +
      "](" +
      url +
      "). The installer includes Node. The optional npm launcher requires Node " +
      LAUNCHER_NODE_ENGINE +
      ".",
    "",
    "| This computer | Requirement | Download |",
    "| --- | --- | ---: |",
    ...rows,
    "| Windows | [WSL2 distribution](#windows-wsl2) | Matching Linux archive |",
    "| Alpine, musl or older glibc | [Docker](/platforms/docker) | Container image |",
    "| Existing server | Browser and access to your gateway | Web UI only |",
    "",
    "Archive sizes exclude optional browser and model downloads. Archive verification does not establish Apple notarization or Windows code signing.",
    "<!-- release-support:end -->",
  ].join("\n");
}

export async function renderGuide(doc: string, release: Release) {
  const block = /<!-- release-support:start -->[\s\S]*?<!-- release-support:end -->/;
  if (!block.test(doc)) throw Error("Missing support table markers");
  const result = await format(guide, supportTable(release));
  if (result.errors.length) throw Error("Cannot format release table");
  return doc.replace(block, result.code.trim());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const doc = fs.readFileSync(guide, "utf8").replaceAll("\r\n", "\n");
  fs.writeFileSync(guide, await renderGuide(doc, JSON.parse(fs.readFileSync(snapshot, "utf8"))));
}
