import JSZip from "jszip";

// Read only text-bearing XML parts. No macros, external links, HTML,
// formula evaluation or embedded media. Limit expanded bytes while inflating.
export async function readOffice(bytes: Uint8Array, word: boolean) {
  const zip = await JSZip.loadAsync(bytes);
  let remaining = 4_000_000;
  const rejectFile = () =>
    new Error("Unreadable or oversized Office document. Export it as text or CSV.");
  async function xml(name: string) {
    const part = zip.file(name);
    if (!part) throw rejectFile();
    const source = await new Promise<string>((resolve, reject) => {
      const chunks: string[] = [];
      // JSZip exposes this on file entries at runtime but types it only on archives.
      const reader = part as JSZip.JSZipObject & {
        internalStream: (format: "string") => JSZip.JSZipStreamHelper<string>;
      };
      const stream = reader.internalStream("string");
      stream
        .on("data", (chunk) => {
          remaining -= chunk.length;
          if (remaining < 0) {
            stream.pause();
            reject(rejectFile());
            return;
          }
          chunks.push(chunk);
        })
        .on("error", () => reject(rejectFile()))
        .on("end", () => resolve(chunks.join("")))
        .resume();
    });
    if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw rejectFile();
    const doc = new DOMParser().parseFromString(source, "application/xml");
    if (doc.querySelector("parsererror")) throw rejectFile();
    return doc;
  }
  function all(root: Document | Element, tag: string) {
    return Array.from(root.querySelectorAll("*")).filter(
      (el) => el.localName.split(":").pop()?.toLowerCase() === tag.toLowerCase(),
    );
  }
  const strings = (el: Element) =>
    all(el, "t")
      .map((t) => t.textContent ?? "")
      .join("");
  if (word)
    return all(await xml("word/document.xml"), "p")
      .map(strings)
      .join("\n");
  const shared = zip.file("xl/sharedStrings.xml")
    ? all(await xml("xl/sharedStrings.xml"), "si").map(strings)
    : [];
  const sheets = Object.keys(zip.files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  if (!sheets.length || sheets.length > 20) throw rejectFile();
  let result = "";
  for (const name of sheets.toSorted()) {
    const page = await xml(name);
    result += "[" + name.split("/").pop() + "]\n";
    for (const row of all(page, "row")) {
      for (const cell of all(row, "c")) {
        const type = cell.getAttribute("t");
        const data = all(cell, "v")[0]?.textContent;
        if (data == null && all(cell, "f").length)
          throw new Error("Recalculate this workbook and save it before attaching.");
        const value =
          type === "inlineStr" ? strings(cell) : type === "s" ? shared[Number(data)] : (data ?? "");
        if (value === undefined) throw rejectFile();
        result += (cell.getAttribute("r") ?? "") + "=" + JSON.stringify(value) + " ";
        if (result.length > 64000) throw rejectFile();
      }
      result += "\n";
    }
  }
  return result;
}
