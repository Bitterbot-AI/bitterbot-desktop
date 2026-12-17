// Compare deterministic PNGs from the same browser. A changed capture needs
// review, while structural and interaction regressions fail capture.mjs.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";

const [base, current, out] = process.argv.slice(2).map((p) => path.resolve(p));
if (!out) throw new Error("Usage: compare.mjs <base> <current> <output.html>");
function link(file) {
  const relative = path.relative(path.dirname(out), file);
  return path.isAbsolute(relative)
    ? pathToFileURL(file).href
    : relative.split(path.sep).map(encodeURIComponent).join("/");
}
function images(dir) {
  return fs
    .readdirSync(dir)
    .filter((name) => /^populated-[0-9]+-(dark|light)-[a-z0-9-]+\.png$/.test(name));
}
const before = images(base);
const after = images(current);
if (!before.length || !after.length) throw new Error("Missing populated captures");
async function changedPixels(a, b) {
  if (fs.readFileSync(a).equals(fs.readFileSync(b))) return 0;
  const [left, right] = await Promise.all(
    [a, b].map((file) => sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })),
  );
  if (left.info.width !== right.info.width || left.info.height !== right.info.height) return null;
  let changed = 0;
  for (let i = 0; i < left.data.length; i += 4) {
    if (left.data.readUInt32LE(i) !== right.data.readUInt32LE(i)) changed++;
  }
  return changed;
}
const records = [];
for (const name of [...new Set([...before, ...after])].sort()) {
  const a = path.join(base, name),
    b = path.join(current, name);
  const pixels = before.includes(name) && after.includes(name) ? await changedPixels(a, b) : null;
  const status = !before.includes(name)
    ? "Added"
    : !after.includes(name)
      ? "Removed"
      : pixels === null
        ? "Resized"
        : pixels === 0
          ? "Unchanged"
          : "Changed";
  records.push({
    name,
    status,
    pixels,
    base: before.includes(name) ? link(a) : null,
    current: after.includes(name) ? link(b) : null,
  });
}
records.sort((a, b) => (b.pixels ?? Infinity) - (a.pixels ?? Infinity));
const changed = records.filter((row) => row.status !== "Unchanged").length;
const summary =
  changed +
  " of " +
  records.length +
  " populated captures differ. Review changes in the desktop-screens artifact.";
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY)
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
fs.writeFileSync(
  out,
  `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Bitterbot · Visual review</title>
<style>
:root{color-scheme:light dark;font:16px system-ui,sans-serif}body{margin:0;padding:1.25rem 3vw}
h1{font-size:1.5rem}nav{display:flex;align-items:center;flex-wrap:wrap;gap:.65rem}
select,button{max-width:100%;min-height:2.5rem;font:inherit;padding:.25rem .6rem;border:1px solid #86868670;border-radius:.6rem}
main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}img{display:block;max-width:100%;max-height:78vh;border:1px solid #8885;border-radius:.75rem;margin:auto}
h2{font-size:1rem} @media(max-width:760px){main{grid-template-columns:1fr}}
</style>
<h1>Bitterbot · Visual review</h1>
<p>${changed} of ${records.length} populated captures differ. Open any image at full size to inspect it.</p>
<nav aria-label="Select capture">
<select id="filter" aria-label="Filter"><option>All</option><option>Differences</option></select>
<select id="pick" aria-label="Screen"></select><button id="prev">Previous</button><button id="next">Next</button></nav>
<main id="pair"></main><script>
const rows=${JSON.stringify(records).replaceAll("<", "\\u003c")};
const pick=document.getElementById("pick"),filter=document.getElementById("filter"),pair=document.getElementById("pair");
let list=[];
function show(){
  pair.replaceChildren();
  const row=list[pick.selectedIndex];
  if(!row)return;
  for(const key of ["base","current"]){
    const side=document.createElement("section"),title=document.createElement("h2");
    title.textContent=key==="base"?"Before":"Current";side.append(title);
    if(row[key]){
      const a=document.createElement("a"),img=document.createElement("img");
      a.href=row[key];img.src=row[key];img.alt=title.textContent+" "+row.name;a.append(img);side.append(a);
    }else side.append("No capture");
    pair.append(side);
  }
}
function refresh(){
  list=rows.filter(r=>!filter.selectedIndex||r.status!=="Unchanged");
  pick.replaceChildren(...list.map(r=>new Option((r.pixels?r.pixels.toLocaleString()+" px":r.status)+" · "+r.name.slice(10,-4))));
  show();
}
function step(n){if(list.length){pick.selectedIndex=(pick.selectedIndex+n+list.length)%list.length;show();}}
document.getElementById("prev").onclick=()=>step(-1);document.getElementById("next").onclick=()=>step(1);
filter.onchange=refresh;pick.onchange=show;filter.selectedIndex=${changed ? 1 : 0};refresh();
</script></html>`,
);
