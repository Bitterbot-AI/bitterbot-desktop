import { expect, it } from "vitest";
import { groupReadingList, openReadingList } from "./reading-list.js";
const sources = [
  { name: "a", text: "battery storage solar power" },
  { name: "b", text: "battery storage electricity" },
  { name: "c", text: "wetland habitat birds" },
  { name: "d", text: "wetland birds coastal" },
  { name: "e", text: "wetland birds coastal" },
];
it("groups topics independently of file order and keeps copies and source links", async () => {
  const list = await groupReadingList(sources);
  expect(await groupReadingList(sources.toReversed())).toEqual(list);
  expect(list.documents).toHaveLength(4);
  expect(list.documents.find((d) => d.name === "d")?.copies).toEqual(["e"]);
  expect(list.groups.map((g) => g.ids.length)).toEqual([2, 2]);
  expect(list.shortlist).toEqual(list.groups.map((g) => g.ids[0]));
  list.groups[0]!.label = "New topic";
  expect(await openReadingList(JSON.stringify(list))).toEqual(list);
  list.documents[0]!.text = "tampered";
  await expect(openReadingList(JSON.stringify(list))).rejects.toThrow(/matches/);
});
it("uses normalized external vectors in input order and rejects malformed or empty rows", async () => {
  const vectors = [
    [1, 0],
    [0, 1],
    [8, 0],
    [0, 3],
    [0, 3],
  ];
  const list = await groupReadingList(sources, vectors);
  const groupFor = (name: string) =>
    list.groups.find((g) => g.ids.includes(list.documents.find((d) => d.name === name)!.id));
  expect(groupFor("a")?.ids).toHaveLength(2);
  expect(groupFor("a")).toBe(groupFor("c"));
  expect(groupFor("b")).toBe(groupFor("d"));
  expect(groupFor("a")).not.toBe(groupFor("b"));
  for (const invalid of [
    null,
    [],
    [[0]],
    [[NaN]],
    [[Infinity]],
    [[1, 2], [1]],
    [[1, 2, 3]],
    [Array(8193).fill(1)],
  ])
    await expect(groupReadingList(sources.slice(0, 2), invalid)).rejects.toThrow(/unusable/);
  await expect(groupReadingList(sources.slice(0, 1), [[0, 0]])).rejects.toThrow(/unusable/);
});
it("enforces nonempty inputs, text encoding, source and byte limits", async () => {
  for (const text of [" ", "\u0000abc", "é".repeat(16385)])
    await expect(groupReadingList([{ name: "paper", text }])).rejects.toThrow();
  await expect(groupReadingList([])).rejects.toThrow();
  await expect(groupReadingList(Array(25).fill(sources[0]))).rejects.toThrow();
  expect(
    (await groupReadingList([{ name: "paper", text: "é".repeat(16384) }])).shortlist,
  ).toHaveLength(1);
});
