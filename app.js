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
function reparse() {
  const previous = parsed;
  parse();
  if (draft) reconcileOverlayEdits(previous, parsed);
}
function reconcileOverlayEdits(previous, next) {
  const previousOverlays = previous ? previous.record.overlays : [];
  const nextOverlays = next ? next.record.overlays : [];
  const edits = draft.overlayEdits || {};
  const used = new Set();
  const reconciled = {};
  Object.keys(edits).sort((a, b) => Number(a) - Number(b)).forEach(key => {
    const old = previousOverlays[Number(key)];
    if (!old) return;
    const match = nextOverlays.findIndex((o, index) =>
      !used.has(index) && o.geometry === old.geometry && o.name === old.name);
    if (match >= 0) {
      reconciled[match] = edits[key];
      used.add(match);
    }
  });
  draft.overlayEdits = reconciled;
}

function newFlag() {
  draft = { id: "flag_" + Date.now().toString(36), country: "", description: "", overlayEdits: {}, customOverlays: [] };
  parsed = null; message = ""; view = "editor"; renderAll();
}
function openFlag(id) {
  const f = db.flags.find(x => x.id === id);
  if (!f) return;
  const savedOverlays = Array.isArray(f.overlays) ? f.overlays : [];
  draft = {
    id: f.id,
    country: f.country,
    description: f.description,
    overlayEdits: {},
    customOverlays: savedOverlays.filter(o => o && o.customGeometry).map(o => ({
      ...o,
      vertices: Array.isArray(o.vertices) ? o.vertices.map(p => Array.isArray(p) ? [...p] : []) : o.vertices,
      position: o.position && { ...o.position }
    }))
  };
  message = ""; view = "editor"; parse();
  if (parsed) {
    savedOverlays.forEach(o => {
      if (o && o.customized && Number.isInteger(o.sourceIndex) && o.sourceIndex < parsed.record.overlays.length) {
        const { customized, sourceIndex, ...edit } = o;
        draft.overlayEdits[sourceIndex] = edit;
      }
    });
  }
  renderAll();
}
function saveFlag() {
  if (!draft) return;
  if (!draft.country.trim()) { message = "Add a country name before saving."; renderEditor(); return; }
  const controls = $("geometryControls");
  const invalidInput = controls && controls.querySelector("input:invalid");
  if (invalidInput) {
    message = "Enter valid coordinates within the displayed flag ratio.";
    $("editorMessage").textContent = message;
    invalidInput.reportValidity();
    return;
  }
  const parsedGeometry = parsed
    ? parsed.record.overlays.map((o, index) => ({ ...o, ...(draft.overlayEdits[index] || {}) }))
    : [];
  const polygons = [...parsedGeometry, ...(draft.customOverlays || [])].filter(o => o.geometry === "polygon");
  if (polygons.some(o => !Array.isArray(o.vertices) || o.vertices.length < 3)) {
    message = "Each polygon needs at least three points.";
    $("editorMessage").textContent = message;
    return;
  }
  reparse();
  const parsedOverlays = parsed ? parsed.record.overlays.map((o, index) => {
    const edit = draft.overlayEdits[index];
    return edit ? { ...o, ...edit, customized: true, sourceIndex: index } : o;
  }) : [];
  const record = {
    id: draft.id,
    country: draft.country.trim(),
    description: draft.description,          // original text is always kept
    ...(parsed ? parsed.record : { format: null, field: null }),
    overlays: [...parsedOverlays, ...(draft.customOverlays || [])],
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
      <span class="muted" id="editorMessage">${esc(message)}</span>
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
    <section class="geometry-controls" id="geometryControls">
      <h3>Object geometry</h3>
      <p class="muted" id="coordinateHelp"></p>
      <p class="muted">Edit objects parsed from the description, or add additional overlays.</p>
      <div class="actions">
        <button class="secondary small" id="addCustomCircle">+ Add circle</button>
        <button class="secondary small" id="addCustomPolygon">+ Add polygon</button>
      </div>
      <div id="parsedGeometryControls"></div>
      <div id="customGeometryControls"></div>
    </section>
    <div class="actions">
      <button class="secondary" id="showRecord">Show record</button>
      <button id="saveBtn">Save flag</button>
      <button class="danger" id="deleteBtn">Delete</button>
    </div>
    <div id="results"></div>`;
  $("country").oninput = e => { draft.country = e.target.value; };
  const onDesc = e => {
    draft.description = e.target.value;
    message = "";
    reparse();
    renderLive();
    renderResults();
    renderGeometryControls();
    updateSuggest();
  };
  ["input", "change", "paste"].forEach(ev => $("desc").addEventListener(ev, onDesc));
  $("desc").addEventListener("keyup", e => { if (!["ArrowDown","ArrowUp","Tab","Enter","Escape"].includes(e.key)) updateSuggest(); });
  $("desc").addEventListener("keydown", suggestKeys);
  $("desc").addEventListener("click", updateSuggest);
  $("desc").addEventListener("blur", () => setTimeout(hideSuggest, 150));
  $("saveBtn").onclick = saveFlag;
  $("deleteBtn").onclick = () => deleteFlag(draft.id);
  $("showRecord").onclick = () => { const r = $("record"); r.classList.toggle("hidden"); };
  $("addCustomCircle").onclick = () => {
    const units = coordinateRatioUnits();
    draft.customOverlays.push({
      customGeometry: true,
      geometry: "disc",
      name: "circle",
      colour: "#DA291C",
      hex: "#DA291C",
      anchor: "centre",
      position: { x: 0.5, y: 0.5 },
      size: 0.4 * units.height / units.width,
      vertices: null
    });
    renderGeometryControls();
    renderLive();
    renderResults();
  };
  $("addCustomPolygon").onclick = () => {
    draft.customOverlays.push({
      customGeometry: true,
      geometry: "polygon",
      name: "polygon",
      colour: "#DA291C",
      hex: "#DA291C",
      anchor: null,
      position: null,
      size: null,
      vertices: [[0, 0], [0.5, 0], [0, 1]]
    });
    renderGeometryControls();
    renderLive();
    renderResults();
  };
  renderLive();
  renderResults();
  renderGeometryControls();
}

function coordinateRatioUnits() {
  const fm = parsed && parsed.record ? parsed.record.format || {} : {};
  if (fm.shape === "square") return { width: 1, height: 1, label: "1:1" };
  if (fm.ratio) {
    const [width, height] = fm.ratio.split(":").map(Number);
    if (Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0) {
      return { width, height, label: fm.ratio };
    }
  }
  return { width: 3, height: 2, label: "3:2 (default)" };
}

function displayedCoordinate(value, extent) {
  return Number.isFinite(value) ? Number((value * extent).toFixed(4)) : "";
}

function overlayPosition(o) {
  if (o.position && Number.isFinite(o.position.x) && Number.isFinite(o.position.y)) return o.position;
  const anchor = OVERLAY_ANCHOR[o.anchor] || OVERLAY_ANCHOR.centre;
  return { x: anchor[0], y: anchor[1] };
}

function editableVertices(o) {
  if (Array.isArray(o.vertices)) return o.vertices;
  if (o.geometry === "triangle") return [[0, 0], [0, 1], [0.5, 0.5]];
  return [];
}

function geometryCoordinateInput(label, value, extent, scope, index, kind, axis, pointIndex) {
  const pointAttr = pointIndex === undefined ? "" : ` data-point="${pointIndex}"`;
  return `<label>${label}<input type="number" min="0" max="${esc(extent)}" step="any" required
    value="${esc(value)}" aria-label="${esc(label)}"
    data-geometry-control data-scope="${scope}" data-index="${index}" data-kind="${kind}"
    data-axis="${axis}"${pointAttr}></label>`;
}

function geometryCard(o, scope, index, units) {
  const title = o.geometry === "disc" ? "Circle"
    : o.geometry === "polygon" ? "Polygon"
    : o.geometry === "triangle" ? "Triangle"
    : o.name || o.geometry;
  const colorInput = scope === "custom"
    ? `<label>Fill<input type="color" value="${esc(/^#[0-9a-f]{6}$/i.test(o.hex || "") ? o.hex : "#DA291C")}"
         aria-label="${esc(title)} fill colour" data-geometry-control data-scope="custom"
         data-index="${index}" data-kind="colour"></label>`
    : "";
  const removeButton = scope === "custom"
    ? `<button class="small danger" data-geometry-action="remove-shape" data-scope="custom" data-index="${index}">Remove</button>`
    : "";
  const points = editableVertices(o);
  const polygon = o.geometry === "polygon" || o.geometry === "triangle";
  let geometryFields;
  if (polygon) {
    geometryFields = `
      ${points.map((point, pointIndex) => `<div class="geometry-point-row">
        <strong>Point ${pointIndex + 1}</strong>
        ${geometryCoordinateInput("x coordinate", displayedCoordinate(point[0], units.width), units.width, scope, index, "vertex", "x", pointIndex)}
        ${geometryCoordinateInput("y coordinate", displayedCoordinate(point[1], units.height), units.height, scope, index, "vertex", "y", pointIndex)}
        <button class="small danger" data-geometry-action="remove-point" data-scope="${scope}" data-index="${index}" data-point="${pointIndex}" aria-label="Remove point ${pointIndex + 1}">×</button>
      </div>`).join("")}
      <button class="secondary small" data-geometry-action="add-point" data-scope="${scope}" data-index="${index}">+ Add point</button>`;
  } else {
    const position = overlayPosition(o);
    const isCircle = o.geometry === "disc";
    const diameter = Number.isFinite(o.size) ? o.size * units.width : 0.4 * units.height;
    geometryFields = `<div class="geometry-point-row">
      <strong>${isCircle ? "Centre" : "Position"}</strong>
      ${geometryCoordinateInput("x coordinate", displayedCoordinate(position.x, units.width), units.width, scope, index, "position", "x")}
      ${geometryCoordinateInput("y coordinate", displayedCoordinate(position.y, units.height), units.height, scope, index, "position", "y")}
      ${isCircle ? `<label>Diameter (width units)<input type="number" min="0" max="${esc(units.width)}" step="any" required
        value="${esc(Number(diameter.toFixed(4)))}" aria-label="Circle diameter in width units"
        data-geometry-control data-scope="${scope}" data-index="${index}" data-kind="diameter"></label>` : ""}
    </div>`;
  }
  return `<div class="geometry-card">
    <div class="geometry-card-heading"><strong>${esc(title)}</strong>${colorInput}${removeButton}</div>
    ${geometryFields}
  </div>`;
}

function renderGeometryControls() {
  const parsedContainer = $("parsedGeometryControls");
  const customContainer = $("customGeometryControls");
  const help = $("coordinateHelp");
  if (!parsedContainer || !customContainer || !help || !draft) return;
  const units = coordinateRatioUnits();
  help.textContent = `Coordinates use the ${units.label} flag ratio: x is 0-${units.width} (hoist to fly), y is 0-${units.height} (top to bottom). Values are saved proportionally.`;
  const overlays = parsed ? parsed.record.overlays : [];
  parsedContainer.innerHTML = overlays.length
    ? `<h4>Objects from description</h4>${overlays.map((o, i) => geometryCard({ ...o, ...(draft.overlayEdits[i] || {}) }, "parsed", i, units)).join("")}`
    : '<p class="muted">No described objects to position yet. Use the buttons above to add a shape.</p>';
  customContainer.innerHTML = draft.customOverlays.length
    ? `<h4>Additional overlays</h4>${draft.customOverlays.map((o, i) => geometryCard(o, "custom", i, units)).join("")}`
    : "";

  const container = $("geometryControls");
  container.querySelectorAll("[data-geometry-control]").forEach(input => {
    input.oninput = () => {
      const scope = input.dataset.scope;
      const index = Number(input.dataset.index);
      const kind = input.dataset.kind;
      const target = scope === "custom"
        ? draft.customOverlays[index]
        : { ...(parsed.record.overlays[index] || {}), ...(draft.overlayEdits[index] || {}) };
      if (!target) return;
      if (kind === "colour") {
        target.colour = input.value;
        target.hex = input.value;
        renderLive();
        renderResults();
        return;
      }
      if (!input.value || !input.validity.valid) return;
      const value = Number(input.value);
      if (!Number.isFinite(value)) return;
      const unitsNow = coordinateRatioUnits();
      if (kind === "diameter") {
        target.size = value / unitsNow.width;
      } else if (kind === "position") {
        const position = overlayPosition(target);
        position[input.dataset.axis] = value / (input.dataset.axis === "x" ? unitsNow.width : unitsNow.height);
        target.position = position;
      } else if (kind === "vertex") {
        const pointIndex = Number(input.dataset.point);
        const axisIndex = input.dataset.axis === "x" ? 0 : 1;
        const extent = axisIndex === 0 ? unitsNow.width : unitsNow.height;
        if (scope === "custom") {
          target.vertices[pointIndex][axisIndex] = value / extent;
        } else {
          const edit = draft.overlayEdits[index] || {};
          const vertices = editableVertices(target).map(point => [...point]);
          vertices[pointIndex][axisIndex] = value / extent;
          edit.geometry = "polygon";
          edit.vertices = vertices;
          draft.overlayEdits[index] = edit;
        }
      }
      if (scope === "custom") draft.customOverlays[index] = target;
      else if (kind !== "vertex") draft.overlayEdits[index] = { ...(draft.overlayEdits[index] || {}), [kind === "position" ? "position" : "size"]: target[kind === "position" ? "position" : "size"] };
      renderLive();
      renderResults();
    };
  });

  container.querySelectorAll("[data-geometry-action]").forEach(button => {
    button.onclick = () => {
      const scope = button.dataset.scope;
      const index = Number(button.dataset.index);
      if (button.dataset.geometryAction === "remove-shape") {
        draft.customOverlays.splice(index, 1);
      } else {
        let target;
        if (scope === "custom") {
          target = draft.customOverlays[index];
        } else {
          const base = parsed.record.overlays[index];
          const edit = draft.overlayEdits[index] || {};
          target = { ...base, ...edit };
          if (!Array.isArray(target.vertices) && target.geometry === "triangle") {
            edit.geometry = "polygon";
            edit.vertices = editableVertices(target).map(point => [...point]);
            draft.overlayEdits[index] = edit;
            target = { ...target, ...edit };
          }
        }
        if (button.dataset.geometryAction === "add-point") {
          target.vertices.push([0.5, 0.5]);
        } else {
          target.vertices.splice(Number(button.dataset.point), 1);
        }
        if (scope === "custom") draft.customOverlays[index] = target;
        else draft.overlayEdits[index] = { ...(draft.overlayEdits[index] || {}), geometry: "polygon", vertices: target.vertices };
      }
      renderGeometryControls();
      renderLive();
      renderResults();
    };
  });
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
  reparse(); renderLive(); renderResults();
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

function currentEditorRecord() {
  const record = parsed ? parsed.record : { format: null, field: null, overlays: [] };
  const overlays = parsed
    ? parsed.record.overlays.map((o, index) => ({ ...o, ...(draft.overlayEdits[index] || {}) }))
    : [];
  return { ...record, overlays: [...overlays, ...(draft.customOverlays || [])] };
}

function renderResults() {
  const el = $("results");
  if (!parsed) {
    const hint = draft && draft.description.trim() ? "" : '<p class="muted">Start typing a description. Recognised, inferred and unknown parts appear here.</p>';
    el.innerHTML = `${hint}<pre id="record" class="hidden" style="margin-top:12px">${esc(JSON.stringify(currentEditorRecord(), null, 2))}</pre>`;
    return;
  }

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
    <pre id="record" class="hidden" style="margin-top:12px">${esc(JSON.stringify(currentEditorRecord(), null, 2))}</pre>`;

  el.querySelectorAll("[data-learn]").forEach(b => b.onclick = () => {
    const i = +b.dataset.learn;
    const phrase = phrases[i].phrase;
    const [kind, val] = $("cls" + i).value.split(":");
    const concept = kind === "id"
      ? FlagParser.learn(db.vocabulary, phrase, null, val)
      : FlagParser.learn(db.vocabulary, phrase, val);
    save();
    reparse();
    message = `Learned “${phrase}” as ${concept.category}. Future descriptions will recognise it.`;
    renderAll();
  });
}

const OVERLAY_ANCHOR = { centre:[.5,.5], hoist:[.25,.5], left:[.25,.5], fly:[.75,.5], right:[.75,.5], top:[.5,.25], bottom:[.5,.75] };

function overlaySVG(o, W, H) {
  if (!o.geometry || !o.hex) return "";
  const anchor = OVERLAY_ANCHOR[o.anchor] || OVERLAY_ANCHOR.centre;
  const ax = o.position && Number.isFinite(o.position.x) ? o.position.x : anchor[0];
  const ay = o.position && Number.isFinite(o.position.y) ? o.position.y : anchor[1];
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
    case "polygon": {
      const vertices = Array.isArray(o.vertices)
        ? o.vertices.filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
            p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1)
        : [];
      if (vertices.length < 3) return "";
      svg = `<polygon points="${vertices.map(p => `${p[0] * W},${p[1] * H}`).join(" ")}" fill="${c}"${fim}/>`;
      break;
    }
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
  const usesAnchorPosition = !["saltire", "triangle", "pall", "chevron", "polygon"].includes(o.geometry);
  const centeredGeometry = usesAnchorPosition ? sizedSvg
    : o.position ? `<g transform="translate(${cx - W / 2} ${cy - H / 2})">${sizedSvg}</g>`
    : sizedSvg;
  return Number.isFinite(o.rotation)
    ? `<g transform="rotate(${o.rotation} ${cx} ${cy})">${centeredGeometry}</g>`
    : centeredGeometry;
}

function renderLive() {
  const el = $("live");
  if (!el) return;
  const rec = parsed ? parsed.record
    : { format: { shape: "rectangle", ratio: "3:2" }, field: { type: "fill", colour: null, hex: null }, overlays: [] };
  const units = coordinateRatioUnits();
  const ratio = units.width / units.height;
  const W = Math.round(200 * ratio), H = 200;
  const rects = FlagParser.leaves(rec.field);
  const overlays = (rec.overlays || []).map((o, index) => ({ ...o, ...(draft.overlayEdits[index] || {}) }))
    .concat(draft.customOverlays || []);
  const bands = rects.map(r =>
    `<div style="position:absolute;left:${r.x * 100}%;top:${r.y * 100}%;width:${r.w * 100}%;height:${r.h * 100}%;` +
    `background:${esc(r.colour ? FlagParser.colourHex(r.colour) : GREY)}"></div>`).join("");
  const layers = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"
    style="position:absolute;inset:0;width:100%;height:100%">${overlays.map(o => overlaySVG(o, W, H)).join("")}</svg>`;
  const empty = !rects.some(r => r.colour) && !overlays.some(o => o.hex);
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
