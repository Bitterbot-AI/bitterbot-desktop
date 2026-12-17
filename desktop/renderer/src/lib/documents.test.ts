import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { composeDocuments, splitDocuments, csvPreview, readDocument } from "./documents";
import { normalizeMessages } from "./message-utils";
import { readOffice } from "./office";
describe("document history", () => {
  it("preserves CSV, line breaks and markup without exposing it as renderer markup", () => {
    const docs = [
      { name: "report.csv", text: 'day,value\r\n"a,b","line 1\nline 2"\r\n' },
      { name: "notes.md", text: "<think>hello</think>" },
    ];
    const content = composeDocuments("Review", docs);
    const [message] = normalizeMessages([{ role: "user", content }]);
    expect(splitDocuments(message.content)).toEqual({ text: "Review", documents: docs });
    expect(csvPreview(docs[0].text)).toEqual([
      ["day", "value"],
      ["a,b", "line 1\nline 2"],
    ]);
    expect(splitDocuments(content.slice(0, -2)).documents).toEqual([]);
  });
  it("reads inert Word paragraphs and Excel cell values", async () => {
    const file = new JSZip();
    file.file("word/document.xml", '<d xmlns="urn:test"><p><t>Quarterly report</t></p></d>');
    file.file(
      "xl/worksheets/sheet1.xml",
      '<worksheet><row><c r="A1" t="s"><v>0</v></c><c r="B1"><v>7</v></c></row></worksheet>',
    );
    file.file("xl/sharedStrings.xml", "<sst><si><t>count</t></si></sst>");
    const bytes = await file.generateAsync({ type: "uint8array" });
    expect(await readOffice(bytes, true)).toBe("Quarterly report");
    expect(await readOffice(bytes, false)).toContain('A1="count" B1="7"');
  });
  it("rejects binary, huge and unreadable input", async () => {
    const sample = (name: string, data: string) =>
      ({
        name,
        size: data.length,
        arrayBuffer: async () => new TextEncoder().encode(data).buffer,
      }) as File;
    await expect(readDocument(sample("doc.pdf", "broken"))).rejects.toThrow("Invalid PDF");
    await expect(readDocument(sample("doc.txt", "a\0b"))).rejects.toThrow();
    await expect(readDocument(sample("doc.md", "a".repeat(64001)))).rejects.toThrow();
  });
  it("binds a recorded result only to the corresponding call in the same turn", () => {
    const call = {
      role: "assistant",
      content: [
        { type: "toolCall", id: "tool", name: "memory_search", arguments: { query: "fruit" } },
      ],
    };
    const result = {
      role: "toolResult",
      toolCallId: "tool",
      content: [{ type: "text", text: "apples" }],
    };
    expect(normalizeMessages([call, result])[0].toolCalls?.[0].result).toBe("apples");
    expect(
      normalizeMessages([call, { role: "user", content: "new" }, result])[0].toolCalls?.[0].result,
    ).toBeUndefined();
  });
});
