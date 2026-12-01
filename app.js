const KEY = "flagDatabase.v2";
const CATS = FlagParser.CATEGORIES;
const $ = id => document.getElementById(id);
const GREY = "#d9d9d9";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

let db = load();
let draft = null;      // { id, country, description, savedAt? }
let parsed = null;     // result of FlagParser.parse
let view = "editor";
let message = "";

// Built-in terms are refreshed from the current parser on every load, so saved
// data from an older version can't keep out-of-date attributes (e.g. "hoist" with no side).
// Terms you've taught the parser are kept.
function reconcileVocabulary(saved) {
  const seeds = FlagParser.seedVocabulary();
  const builtIn = seeds.map(seed => {
    const old = saved.find(c => c.source === "built-in" && c.category === seed.category && c.name === seed.name);
    const terms = [...new Set([...seed.terms, ...(old ? old.terms : [])])];
    return { ...seed, id: old ? old.id : seed.id, terms };
  });
  const seedNames = new Set(seeds.map(c => c.category + ":" + c.name));
  const orphanBuiltIn = saved.filter(c => c.source === "built-in" && !seedNames.has(c.category + ":" + c.name));
  const learned = saved.filter(c => c.source !== "built-in");
  return [...builtIn, ...orphanBuiltIn, ...learned];
}

function load() {
  try {
    const x = JSON.parse(localStorage.getItem(KEY));
    if (x && Array.isArray(x.vocabulary) && Array.isArray(x.flags)) {
      x.vocabulary = reconcileVocabulary(x.vocabulary);
      return x;
    }
  } catch (e) {}
  return { version: 2, flags: [], vocabulary: FlagParser.seedVocabulary() };
}
function save() { localStorage.setItem(KEY, JSON.stringify(db)); }

function parse() { parsed = draft && draft.description.trim() ? FlagParser.parse(draft.description, db.vocabulary) : null; }

function newFlag() {
  draft = { id: "flag_" + Date.now().toString(36), country: "", description: "" };
  parsed = null; message = ""; view = "editor"; renderAll();
}
function openFlag(id) {
  const f = db.flags.find(x => x.id === id);
  if (!f) return;
  draft = { id: f.id, country: f.country, description: f.description };
  message = ""; view = "editor"; parse(); renderAll();
}
function saveFlag() {
  if (!draft) return;
  if (!draft.country.trim()) { message = "Add a country name before saving."; renderEditor(); return; }
  parse();
  const record = {
    id: draft.id,
    country: draft.country.trim(),
    description: draft.description,          // original text is always kept
    ...(parsed ? parsed.record : { format: null, field: null, overlays: [] }),
    items: parsed ? parsed.items : [],
    updated: new Date().toISOString()
  };
  const i = db.flags.findIndex(f => f.id === record.id);
  if (i >= 0) db.flags[i] = record; else db.flags.push(record);
  save(); message = "Saved."; renderAll();
}
function deleteFlag(id) {
  const f = db.flags.find(x => x.id === id);
  if (!confirm(`Delete ${f ? f.country : "this flag"}?`)) return;
  db.flags = db.flags.filter(x => x.id !== id);
  if (draft && draft.id === id) draft = null;
  save(); renderAll();
}

// ---------- Rendering ----------
function renderAll() { renderList(); renderSummary(); if (view === "vocab") renderVocab(); else renderEditor(); }

function renderList() {
  const rows = db.flags.slice().sort((a, b) => a.country.localeCompare(b.country));
  $("flagList").innerHTML = rows.map(f => `
    <div class="flag-row ${draft && draft.id === f.id ? "active" : ""}">
      <button class="open" data-open="${esc(f.id)}">${esc(f.country)}<div class="muted">${esc(f.format?.shape || "")}</div></button>
      <button class="small danger" data-del="${esc(f.id)}" title="Delete">×</button>
    </div>`).join("") || '<p class="muted">No flags yet.</p>';
  document.querySelectorAll("[data-open]").forEach(b => b.onclick = () => openFlag(b.dataset.open));
  document.querySelectorAll("[data-del]").forEach(b => b.onclick = () => deleteFlag(b.dataset.del));
}
function renderSummary() {
  $("vocabCount").textContent = `${db.vocabulary.length} concepts · ${db.vocabulary.reduce((n, c) => n + c.terms.length, 0)} terms`;
}

function renderEditor() {
  $("vocabView").classList.add("hidden");
  $("editorView").classList.remove("hidden");
  if (!draft) { $("editorView").innerHTML = '<p class="muted">Create a flag or open one from the list.</p>'; return; }
  $("editorView").innerHTML = `
    <div class="actions" style="justify-content:space-between;margin-top:0">
      <h2 style="margin:0">Flag entry</h2>
      <span class="muted">${esc(message)}</span>
    </div>
    <label>Country</label>
    <input id="country" value="${esc(draft.country)}" placeholder="e.g. Ethiopia">
    <div class="livelabel">Live view</div>
    <div id="live"></div>
    <label>Describe the flag</label>
    <div class="wrap">
      <textarea id="desc" placeholder="e.g. Two horizontal stripes, red above black, with a gold star and machete.">${esc(draft.description)}</textarea>
      <div id="suggest" class="suggest hidden"></div>
    </div>
    <div class="actions">
      <button class="secondary" id="showRecord">Show record</button>
      <button id="saveBtn">Save flag</button>
      <button class="danger" id="deleteBtn">Delete</button>
    </div>
    <div id="results"></div>`;
  $("country").oninput = e => { draft.country = e.target.value; };
  const onDesc = e => { draft.description = e.target.value; message = ""; parse(); renderLive(); renderResults(); updateSuggest(); };
  ["input", "change", "paste"].forEach(ev => $("desc").addEventListener(ev, onDesc));
  $("desc").addEventListener("keyup", e => { if (!["ArrowDown","ArrowUp","Tab","Enter","Escape"].includes(e.key)) updateSuggest(); });
  $("desc").addEventListener("keydown", suggestKeys);
  $("desc").addEventListener("click", updateSuggest);
  $("desc").addEventListener("blur", () => setTimeout(hideSuggest, 150));
  $("saveBtn").onclick = saveFlag;
  $("deleteBtn").onclick = () => deleteFlag(draft.id);
  $("showRecord").onclick = () => { const r = $("record"); r.classList.toggle("hidden"); };
  renderLive();
  renderResults();
}

// ---------- Autocomplete ----------
let suggestState = { items: [], idx: 0 };

function suggestionsFor(text, caret) {
  const before = text.slice(0, caret);
  const linePrefix = before.slice(before.lastIndexOf("\n") + 1);
  const trimmed = linePrefix.replace(/^\s+/, "");
  const partialMatch = linePrefix.match(/[a-z0-9\-\/#]*$/i);
  const partial = partialMatch ? partialMatch[0].toLowerCase() : "";
  const items = [];
  if (trimmed.length >= 2) {
    for (const sn of FlagParser.SNIPPETS) {
      if (sn.startsWith(trimmed.toLowerCase()) && sn !== trimmed.toLowerCase()) {
        items.push({ label: sn, note: "phrase", replaceLen: trimmed.length, insert: sn });
      }
    }
  }
  if (partial.length >= 2) {
    const seen = new Set();
    for (const c of db.vocabulary) for (const t of c.terms) {
      if (t.startsWith(partial) && t !== partial && !seen.has(t)) {
        seen.add(t);
        items.push({ label: t, note: c.category, replaceLen: partial.length, insert: t });
      }
    }
  }
  return items.slice(0, 8);
}

function updateSuggest() {
  const ta = $("desc");
  if (!ta || document.activeElement !== ta) return hideSuggest();
  const items = suggestionsFor(ta.value, ta.selectionStart);
  suggestState = { items, idx: 0 };
  renderSuggest();
}

function renderSuggest() {
  const box = $("suggest");
  if (!box) return;
  const { items, idx } = suggestState;
  if (!items.length) return hideSuggest();
  box.classList.remove("hidden");
  box.innerHTML = "";
  items.forEach((it, i) => {
    const row = document.createElement("div");
    if (i === idx) row.className = "on";
    row.innerHTML = `<span>${esc(it.label)}</span><small>${esc(it.note)}</small>`;
    row.onmousedown = e => { e.preventDefault(); acceptSuggestion(i); };
    box.appendChild(row);
  });
  const hint = document.createElement("div");
  hint.className = "hint";
  hint.textContent = "Tab to complete · ↑↓ to choose · Esc to close";
  box.appendChild(hint);
}

function hideSuggest() {
  const box = $("suggest");
  if (box) box.classList.add("hidden");
  suggestState = { items: [], idx: 0 };
}

function acceptSuggestion(i) {
  const ta = $("desc");
  const it = suggestState.items[i];
  if (!it) return;
  const caret = ta.selectionStart;
  const text = ta.value;
  const start = caret - it.replaceLen;
  const next = text.slice(0, start) + it.insert + text.slice(caret);
  ta.value = next;
  const pos = start + it.insert.length;
  ta.setSelectionRange(pos, pos);
  draft.description = next;
  message = "";
  parse(); renderLive(); renderResults();
  hideSuggest();
  ta.focus();
}

function suggestKeys(e) {
  const open = suggestState.items.length > 0 && !$("suggest").classList.contains("hidden");
  if (!open) return;
  if (e.key === "Tab") { e.preventDefault(); acceptSuggestion(suggestState.idx); }
  else if (e.key === "ArrowDown") { e.preventDefault(); suggestState.idx = (suggestState.idx + 1) % suggestState.items.length; renderSuggest(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); suggestState.idx = (suggestState.idx - 1 + suggestState.items.length) % suggestState.items.length; renderSuggest(); }
  else if (e.key === "Escape") { e.preventDefault(); hideSuggest(); }
}

function renderResults() {
  const el = $("results");
  if (!parsed) { el.innerHTML = draft && draft.description.trim() ? "" : '<p class="muted">Start typing a description. Recognised, inferred and unknown parts appear here.</p>'; return; }

  const by = { recognised: [], inferred: [], unknown: [] };
  parsed.items.forEach(i => by[i.status].push(i));
  const swatch = c => c ? `<span class="sw" style="background:${esc(c)}"></span>` : "";
  const col = (title, cls, list) => `
    <div class="col ${cls}"><h3>${title} <span class="badge">${list.length}</span></h3>
      ${list.map(i => `<div class="item">${swatch(i.colour)}${esc(i.text)}<small>${esc(i.group)} · ${esc(i.note)}</small></div>`).join("") || '<span class="muted">Nothing here.</span>'}
    </div>`;

  const phrases = [...new Map(parsed.unrecognised.filter(u => u.phrase).map(u => [u.phrase, u])).values()];
  const classify = phrases.length ? `
    <div class="classify">
      <h3>Unrecognised phrases</h3>
      <p class="muted">Tell the parser what each phrase means. It will recognise it in future descriptions.</p>
      ${phrases.map((u, i) => {
        const phrase = u.phrase;
        const existing = db.vocabulary.slice().sort((a, b) => a.name.localeCompare(b.name));
        return `<div class="row">
          <div><strong>${esc(phrase)}</strong><div class="muted">${esc(u.group)}</div></div>
          <select id="cls${i}">
            <optgroup label="Add to existing concept">
              ${existing.map(c => `<option value="id:${esc(c.id)}">${esc(c.name)} (${esc(c.category)})</option>`).join("")}
            </optgroup>
            <optgroup label="Create new concept">
              ${CATS.map(c => `<option value="new:${c}"${c === (u.group === "Overlay" ? "charge" : "") ? " selected" : ""}>New ${c}</option>`).join("")}
            </optgroup>
          </select>
          <button class="small" data-learn="${i}">Learn</button>
        </div>`;
      }).join("")}
    </div>` : "";

  el.innerHTML = `
    <div class="cols">
      ${col("Recognised", "recognised", by.recognised)}
      ${col("Inferred", "inferred", by.inferred)}
      ${col("Not understood", "unknown", by.unknown)}
    </div>
    ${classify}
    <pre id="record" class="hidden" style="margin-top:12px">${esc(JSON.stringify(parsed.record, null, 2))}</pre>`;

  el.querySelectorAll("[data-learn]").forEach(b => b.onclick = () => {
    const i = +b.dataset.learn;
    const phrase = phrases[i].phrase;
    const [kind, val] = $("cls" + i).value.split(":");
    const concept = kind === "id"
      ? FlagParser.learn(db.vocabulary, phrase, null, val)
      : FlagParser.learn(db.vocabulary, phrase, val);
    save();
    parse();
    message = `Learned “${phrase}” as ${concept.category}. Future descriptions will recognise it.`;
    renderAll();
  });
}

const OVERLAY_ANCHOR = { centre:[.5,.5], hoist:[.25,.5], left:[.25,.5], fly:[.75,.5], right:[.75,.5], top:[.5,.25], bottom:[.5,.75] };

function overlaySVG(o, W, H) {
  if (!o.geometry || !o.hex) return "";
  const [ax, ay] = OVERLAY_ANCHOR[o.anchor] || OVERLAY_ANCHOR.centre;
  const cx = ax * W, cy = ay * H, t = 0.2 * H, c = o.hex;
  const fim = o.fimbriation ? ` stroke="${esc(o.fimbriation.hex || GREY)}" stroke-width="${0.05 * H}"` : "";
  let svg;
  switch (o.geometry) {
    case "cross":
      svg = `<rect x="${cx - t / 2}" y="0" width="${t}" height="${H}" fill="${c}"${fim}/>` +
            `<rect x="0" y="${cy - t / 2}" width="${W}" height="${t}" fill="${c}"${fim}/>`;
      break;
    case "saltire":
      svg = `<line x1="0" y1="0" x2="${W}" y2="${H}" stroke="${c}" stroke-width="${t}"/>` +
            `<line x1="${W}" y1="0" x2="0" y2="${H}" stroke="${c}" stroke-width="${t}"/>`;
      break;
    case "triangle":
      svg = `<polygon points="0,0 0,${H} ${W * 0.5},${H / 2}" fill="${c}"${fim}/>`;
      break;
    case "pall":
      svg = `<path d="M0 0 L${W / 2} ${H / 2} L${W} 0 M${W / 2} ${H / 2} L${W / 2} ${H}" stroke="${c}" stroke-width="${t}" fill="none"/>`;
      break;
    case "chevron":
      svg = `<path d="M0 0 L${W / 2} ${H / 2} L0 ${H}" stroke="${c}" stroke-width="${t}" fill="none"/>`;
      break;
    default:
      svg = `<circle cx="${cx}" cy="${cy}" r="${0.2 * H}" fill="${c}"${fim}/>`;
  }
  const baseWidth = ["cross", "saltire", "pall"].includes(o.geometry) ? W
    : ["triangle", "chevron"].includes(o.geometry) ? W / 2
    : 0.4 * H;
  const scale = Number.isFinite(o.size) ? o.size * W / baseWidth : 1;
  const sizedSvg = scale === 1 ? svg
    : `<g transform="translate(${cx} ${cy}) scale(${scale}) translate(${-cx} ${-cy})">${svg}</g>`;
  return Number.isFinite(o.rotation)
    ? `<g transform="rotate(${o.rotation} ${cx} ${cy})">${sizedSvg}</g>`
    : sizedSvg;
}

function renderLive() {
  const el = $("live");
  if (!el) return;
  const rec = parsed ? parsed.record
    : { format: { shape: "rectangle", ratio: "3:2" }, field: { type: "fill", colour: null, hex: null }, overlays: [] };
  const fm = rec.format || {};
  let ratio = 1.5;
  if (fm.shape === "square") ratio = 1;
  else if (fm.ratio) { const [a, b] = fm.ratio.split(":").map(Number); ratio = a / b; }
  const W = Math.round(200 * ratio), H = 200;
  const rects = FlagParser.leaves(rec.field);
  const bands = rects.map(r =>
    `<div style="position:absolute;left:${r.x * 100}%;top:${r.y * 100}%;width:${r.w * 100}%;height:${r.h * 100}%;` +
    `background:${esc(r.colour ? FlagParser.colourHex(r.colour) : GREY)}"></div>`).join("");
  const layers = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"
    style="position:absolute;inset:0;width:100%;height:100%">${(rec.overlays || []).map(o => overlaySVG(o, W, H)).join("")}</svg>`;
  const empty = !rects.some(r => r.colour) && !(rec.overlays || []).some(o => o.hex);
  el.innerHTML = `<div class="live ${empty ? "ghost" : ""}" style="aspect-ratio:${ratio}">${bands}${layers}</div>`;
}

function renderVocab() {
  $("editorView").classList.add("hidden");
  $("vocabView").classList.remove("hidden");
  const groups = CATS.map(cat => ({ cat, items: db.vocabulary.filter(c => c.category === cat) }));
  $("vocabView").innerHTML = `
    <div class="actions" style="justify-content:space-between;margin-top:0"><h2 style="margin:0">Vocabulary</h2>
      <button class="secondary small" id="backBtn">Back to flag</button></div>
    <p class="muted">Concepts the parser recognises, with their alternative terms. Terms are learned as you classify phrases.</p>
    ${groups.map(g => `<div class="vocab-cat"><h3>${g.cat} <span class="badge">${g.items.length}</span></h3>
      ${g.items.map(c => `<div class="vocab-item"><span><strong>${esc(c.name)}</strong> <span class="muted">${esc(c.terms.join(", "))}</span></span>
        <span class="muted">${esc(c.source)}</span></div>`).join("") || '<span class="muted">None.</span>'}
    </div>`).join("")}`;
  $("backBtn").onclick = () => { view = "editor"; renderAll(); };
}

// ---------- Import / export ----------
$("newFlag").onclick = newFlag;
$("flagsBtn").onclick = () => {
  const list = $("flagList");
  const expanded = list.classList.toggle("hidden");
  $("flagsBtn").setAttribute("aria-expanded", String(!expanded));
};
$("vocabBtn").onclick = () => { view = view === "vocab" ? "editor" : "vocab"; renderAll(); };
$("exportBtn").onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(db, null, 2)], { type: "application/json" }));
  const a = document.createElement("a"); a.href = url; a.download = "flag-database-v2.json"; a.click();
  URL.revokeObjectURL(url);
};
$("importBtn").onclick = () => $("importFile").click();
$("importFile").onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const x = JSON.parse(await file.text());
    if (!Array.isArray(x.flags) || !Array.isArray(x.vocabulary)) throw new Error("Expected flags and vocabulary arrays");
    if (confirm("Replace the browser database with this file?")) { db = x; draft = null; parsed = null; save(); renderAll(); }
  } catch (err) { alert("Could not import: " + err.message); }
  e.target.value = "";
};

$("parserVersion").textContent = `Parser v${FlagParser.VERSION} loaded. Expected v3.`;
$("parserVersion").style.color = FlagParser.VERSION === 3 ? "" : "#b03a2e";
save();
renderAll();
