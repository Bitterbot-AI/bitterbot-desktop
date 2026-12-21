"use strict";
// Standalone, local-only observer. The file format is an allowlist, including on import.
const fields = {
  system: ["baseline", "circles", "buzz", "peer"],
  cohort: ["member", "guest"],
  visit: ["first", "return"],
  condition: ["normal", "approval", "offline", "expired", "changed"],
  outcome: ["complete", "pass", "exit", "failed"],
  help: ["alone", "helped"],
  audience: ["yes", "no"],
  incident: ["yes", "no"],
};
function validate(rows) {
  if (!Array.isArray(rows) || rows.length > 10000)
    throw Error("Choose a study with up to 10,000 observations.");
  const first = new Map(),
    seen = new Set();
  for (const r of rows) {
    if (
      !r ||
      Object.keys(r).length !== 12 ||
      ![r.group, r.person].every((n) => Number.isInteger(n) && n > 0 && n <= 9999) ||
      !Number.isInteger(r.day) ||
      r.day < 1 ||
      r.day > Math.floor(Date.now() / 86400000) ||
      !Number.isInteger(r.ms) ||
      r.ms <= 0 ||
      r.ms > 86400000 ||
      !Object.entries(fields).every(([k, values]) => values.includes(r[k]))
    )
      throw Error("Unsupported study entry. Use study numbers and the provided choices only.");
    if (r.system === "baseline" && r.cohort === "guest")
      throw Error("The original flow requires membership.");
    const key = [r.system, r.cohort, r.condition, r.group, r.person].join("/");
    if (seen.has(key + r.visit)) throw Error("That observation is already recorded.");
    if (r.visit === "first") first.set(key, r.day);
    else if (!first.has(key) || r.day - first.get(key) < 14)
      throw Error("Record the same first session at least 14 days before this follow-up.");
    seen.add(key + r.visit);
  }
  return rows;
}
function summarize(rows) {
  const groups = new Map();
  for (const r of rows) {
    const k = [r.system, r.cohort, r.visit, r.condition].join(" / ");
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  return [...groups].map(([k, g]) => {
    const count = (x) => g.filter((r) => r.outcome === x).length;
    const times = g
      .filter((r) => ["complete", "pass"].includes(r.outcome) && r.help === "alone")
      .map((r) => r.ms)
      .sort((a, b) => a - b);
    const rate = (n) => n + "/" + g.length + " (" + ((n / g.length) * 100).toFixed(1) + "%)";
    return [
      k,
      g.length,
      count("complete"),
      count("pass"),
      count("exit"),
      count("failed"),
      rate(times.length),
      times.length ? (times[Math.ceil(times.length * 0.9) - 1] / 1000).toFixed(1) + " s" : "—",
      rate(g.filter((r) => r.audience === "yes").length),
      g.filter((r) => r.incident === "yes").length,
    ];
  });
}
function startStudy() {
  const el = (id) => document.getElementById(id);
  let rows = [],
    start = 0,
    interval,
    ms = 0,
    undoFloor = 0;
  const reset = () => {
    clearInterval(interval);
    start = 0;
    ms = 0;
    el("setup").disabled = false;
    el("start").disabled = false;
    el("stop").disabled = true;
    el("discard").disabled = true;
    el("finish").hidden = el("finish").disabled = true;
    el("consent").checked = false;
    el("timer").textContent = "0.0 s";
    for (const key of ["outcome", "audience", "incident", "help"]) el(key).value = "";
  };
  function draw() {
    el("rows").replaceChildren();
    for (const values of summarize(rows)) {
      const tr = document.createElement("tr");
      for (const text of values) {
        const cell = document.createElement("td");
        cell.textContent = text;
        tr.append(cell);
      }
      el("rows").append(tr);
    }
    const guests = rows.filter(
      (r) => r.system === "circles" && r.cohort === "guest" && r.visit === "first",
    );
    el("summary").textContent =
      rows.length +
      " observations · " +
      rows.filter((r) => r.visit === "return").length +
      " paired follow-ups · " +
      new Set(guests.map((r) => r.group + "/" + r.person)).size +
      " first-time Circles guests in " +
      new Set(guests.map((r) => r.group)).size +
      " groups." +
      (rows.some((r) => r.incident === "yes") ? " Stop rollout and review incidents." : "");
    el("export").disabled = !rows.length;
    el("undo").disabled = rows.length <= undoFloor;
    el("import").disabled = !!rows.length;
  }
  el("trial").onsubmit = (e) => {
    e.preventDefault();
    if (!start) {
      const selection = Object.fromEntries(Object.keys(fields).map((k) => [k, el(k).value]));
      const r = {
        ...selection,
        group: Number(el("group").value),
        person: Number(el("person").value),
        day: Math.floor(Date.now() / 86400000),
      };
      try {
        validate([
          ...rows,
          { ...r, ms: 1, outcome: "exit", help: "alone", audience: "no", incident: "no" },
        ]);
      } catch (err) {
        el("status").textContent = err.message;
        return;
      }
      if (!el("consent").checked) return;
      el("status").textContent = "";
      start = performance.now();
      el("setup").disabled = el("start").disabled = true;
      el("stop").disabled = el("discard").disabled = false;
      interval = setInterval(() => {
        el("timer").textContent = ((performance.now() - start) / 1000).toFixed(1) + " s";
      }, 100);
      el("stop").focus();
    } else if (ms) {
      const entry = Object.fromEntries(Object.keys(fields).map((k) => [k, el(k).value]));
      try {
        rows = validate([
          ...rows,
          {
            ...entry,
            group: Number(el("group").value),
            person: Number(el("person").value),
            day: Math.floor(Date.now() / 86400000),
            ms,
          },
        ]);
        el("status").textContent = "Observation saved in this tab. Export to keep it.";
        reset();
        draw();
      } catch (err) {
        el("status").textContent = err.message;
      }
    }
  };
  el("stop").onclick = () => {
    ms = Math.max(1, Math.round(performance.now() - start));
    clearInterval(interval);
    el("timer").textContent = (ms / 1000).toFixed(1) + " s";
    el("stop").disabled = true;
    el("finish").disabled = el("finish").hidden = false;
    el("outcome").focus();
  };
  el("discard").onclick = () => {
    reset();
    el("status").textContent = "Trial discarded.";
  };
  el("undo").onclick = () => {
    if (rows.length > undoFloor) rows.pop();
    el("status").textContent = "Last save removed.";
    draw();
  };
  el("export").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(rows)], { type: "application/json" }));
    a.download = "circles-study.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  el("import").onchange = async (e) => {
    try {
      const file = e.target.files[0];
      if (!file || file.size > 4000000) throw Error("Select a study export under 4 MB.");
      const imported = validate(JSON.parse(await file.text()));
      if (rows.length || start) throw Error("Open the study in a fresh tab to import.");
      rows = imported;
      undoFloor = rows.length;
      draw();
      el("status").textContent = "Study loaded.";
    } catch (err) {
      el("status").textContent = err.message;
    }
  };
  reset();
  draw();
}
if (typeof document !== "undefined") startStudy();
