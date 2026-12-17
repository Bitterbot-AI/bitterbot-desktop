// The embed passes a resolved theme in the fragment. Standalone pages follow the system.
export const dashboardStyles = `
:root {
  color-scheme: light;
  --bg:#ffffff; --card:#ffffff; --card-hover:#f1f1f0; --border:#dadcd8;
  --text:#202120; --muted:#515451; --primary:#654397; --primary-dim:#f2ecfa;
  --green:#216447; --orange:#805411; --yellow:#805411; --red:#a33436;
  --blue:#255e96; --purple:#654397; --teal:#236569; --pink:#953559; --indigo:#4c5390;
}
:root[data-theme="dark"] {
    color-scheme:dark;
    --bg:#202120; --card:#202120; --card-hover:#303230; --border:#434641;
    --text:#f1f2ef; --muted:#c6c8c3; --primary:#cca9f0; --primary-dim:#41344e;
    --green:#8ed2ab; --orange:#ebc17c; --yellow:#ebc17c; --red:#ffaaaa;
    --blue:#9ac9fb; --purple:#cca9f0; --teal:#7fccc8; --pink:#f0a2c1; --indigo:#aeb5ff;
  }
body { font: 14px/1.5 Geist, system-ui, sans-serif; overflow-wrap:anywhere; }
.container { padding:24px; max-width:1152px; }
.header,.tabs,.floating-bar { flex-wrap:wrap; gap:8px; }
.header h1 { font-size:1.5rem; font-weight:600; letter-spacing:-.025em; }
.tabs { border:0; gap:4px; }
.tab, .btn { font:inherit; border-radius:8px; padding:7px 11px; min-height:36px; }
.tab { border:0; }
.tab:hover, .tab.active { color:var(--text); background:var(--card-hover); }
.tab.active { font-weight:600; }
.btn-primary { color:var(--bg); background:var(--text); border-color:var(--text); }
.card,.stat-card { border-radius:12px; min-width:0; overflow-x:auto; }
.card:hover { border-color:var(--border); background:var(--card); }
.card h3,.stat-card .label { text-transform:none; font-size:.875rem; letter-spacing:normal; }
:focus-visible { outline:2px solid var(--primary); outline-offset:2px; }
[role=alert]:not([hidden]) { margin:12px 0; padding:12px; border:1px solid var(--border); border-radius:12px; color:var(--red); }
@media (max-width:640px) {
  .container { padding:16px; }
  .header { margin-bottom:12px; }
  .tab { padding-inline:9px; }
  .floating-bar { position:static; padding:12px; gap:12px; }
  .grid,.stats-grid { grid-template-columns:repeat(auto-fit,minmax(min(100%,144px),1fr)); gap:10px; }
  .card,.stat-card { padding:12px; }
  .card .value,.stat-card .value { font-size:1.25rem; }
}
@media (prefers-reduced-motion:reduce) {
  *,*::before,*::after { animation:none !important; transition:none !important; }
}
`;
export const dashboardThemeScript = `
(() => {
  const system = matchMedia("(prefers-color-scheme: dark)");
  function syncTheme() {
    const value = new URLSearchParams(location.hash.slice(1)).get("theme");
    document.documentElement.dataset.theme = value === "light" || value === "dark" ? value : system.matches ? "dark" : "light";
  }
  syncTheme();
  addEventListener("hashchange", syncTheme);
  system.addEventListener("change", syncTheme);
})();
`;
