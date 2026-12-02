const $ = id => document.getElementById(id);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const BUILT_IN_VOCABULARY = FlagParser.seedVocabulary();
const UTC_DAY_MS = 86400000;

let state = {
  flags: [],
  target: null,
  day: null,
  vocabulary: BUILT_IN_VOCABULARY,
  ratios: [],
  colorPalette: [],
  activeColor: null,
  format: {
    locked: false,
    shapeText: "standard rectangular",
    ratioChoice: "",
    customRatio: ""
  },
  lines: [],
  newText: "",
  editingId: null,
  editText: "",
  revealed: false,
  openSlot: null
};

function utcDate() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function selectDailyFlag(flags, date) {
  const sorted = flags.slice().sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const dayNumber = Math.floor(date.getTime() / UTC_DAY_MS);
  const index = ((dayNumber % sorted.length) + sorted.length) % sorted.length;
  return sorted[index];
}

function validRatio(value) {
  const match = String(value || "").match(/^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*$/);
  if (!match) return false;
  return Number(match[1]) > 0 && Number(match[2]) > 0;
}

function colorInfo(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || "")) return null;
  const [r, g, b] = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const delta = max - min;
  const lightness = (max + min) / 2;
  let hue = 0;
  if (delta) {
    if (max === r) hue = ((g - b) / delta + (g < b ? 6 : 0)) * 60;
    else if (max === g) hue = ((b - r) / delta + 2) * 60;
    else hue = ((r - g) / delta + 4) * 60;
  }
  const saturation = delta ? delta / (1 - Math.abs(2 * lightness - 1)) : 0;
  let family = "neutral";
  if (saturation > 0.12) {
    if (hue < 15 || hue >= 345) family = "red";
    else if (hue < 45) family = "orange";
    else if (hue < 70) family = "yellow";
    else if (hue < 170) family = "green";
    else if (hue < 200) family = "cyan";
    else if (hue < 255) family = "blue";
    else if (hue < 290) family = "purple";
    else family = "pink";
  }
  return { hex: hex.toUpperCase(), hue, lightness, family };
}

function gameVocabulary(flags) {
  const colors = new Map();
  const addColor = value => {
    const hex = FlagParser.colourHex(value);
    const info = colorInfo(hex);
    if (info) colors.set(info.hex, info);
  };
  for (const flag of flags) {
    for (const leaf of FlagParser.leaves(flag.field)) addColor(leaf.colour);
    for (const overlay of flag.overlays || []) {
      addColor(overlay.hex || overlay.colour);
      if (overlay.fimbriation) addColor(overlay.fimbriation.hex || overlay.fimbriation.colour);
    }
  }
  state.colorPalette = [...colors.values()].sort((a, b) =>
    a.family.localeCompare(b.family) || b.lightness - a.lightness || a.hex.localeCompare(b.hex));

  const vocabulary = [...BUILT_IN_VOCABULARY];
  for (const name of Object.keys(FlagParser.NAMED_HEX)) {
    const baseHex = FlagParser.NAMED_HEX[name];
    const family = colorInfo(baseHex).family;
    if (family === "neutral") continue;
    for (const shade of ["light", "dark"]) {
      const shadeColor = paletteColor(name, shade);
      if (!shadeColor) continue;
      const term = `${shade} ${name}`;
      vocabulary.push({
        id: `game-${shade}-${name}`,
        category: "colour",
        name: term,
        terms: [term],
        attributes: { value: shadeColor.hex }
      });
    }
  }
  return vocabulary;
}

function paletteColor(name, shade) {
  const baseHex = FlagParser.NAMED_HEX[name];
  const family = baseHex ? colorInfo(baseHex).family : "neutral";
  const familyColors = state.colorPalette.filter(color => color.family === family);
  let options = familyColors;
  if (shade === "light") options = familyColors.filter(color => color.lightness >= 0.55);
  if (shade === "dark") options = familyColors.filter(color => color.lightness <= 0.45);
  if (!options.length) options = familyColors;
  if (!options.length) return null;
  const targetLightness = shade === "light" ? 0.75
    : shade === "dark" ? 0.25
    : colorInfo(baseHex).lightness;
  return options.slice().sort((a, b) =>
    Math.abs(a.lightness - targetLightness) - Math.abs(b.lightness - targetLightness) ||
    a.hex.localeCompare(b.hex))[0];
}

function colorTokens(text) {
  const names = Object.keys(FlagParser.NAMED_HEX).sort((a, b) => b.length - a.length);
  const escapedNames = names.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`#(?:[0-9a-f]{6})\\b|\\b(?:(light|dark)\\s+)?(${escapedNames.join("|")})\\b`, "gi");
  const tokens = [];
  let match;
  while ((match = pattern.exec(text))) {
    const source = match[0];
    const shade = match[1] ? match[1].toLowerCase() : "";
    const name = match[2] ? match[2].toLowerCase() : "";
    const hex = name ? (shade ? paletteColor(name, shade)?.hex : FlagParser.colourHex(name)) : source;
    const info = colorInfo(hex);
    if (info) tokens.push({ start: match.index, end: match.index + source.length, source, shade, name, ...info });
  }
  return tokens;
}

function selectedRatio() {
  if (state.format.ratioChoice === "custom") {
    return validRatio(state.format.customRatio) ? state.format.customRatio.trim() : "";
  }
  return state.format.ratioChoice;
}

function previewRatio() {
  const shape = state.format.locked ? state.format.shape : parsedShape(state.format.shapeText || "rectangle");
  return selectedRatio() || (shape === "square" ? "1:1" : "3:2");
}

function scoringRatio(shape) {
  return selectedRatio() || (shape === "square" ? "1:1" : "");
}

function parsedShape(shapeText) {
  const result = FlagParser.parse(`${shapeText} flag`, state.vocabulary);
  const shapeItem = result.items.find(item => item.group === "Format" && item.note === "shape");
  return shapeItem ? result.record.format.shape : shapeText.trim().toLowerCase();
}

function formatMarkup() {
  if (state.format.locked) return "";
  const custom = state.format.ratioChoice === "custom";
  return `<div class="format-form">
    <label>Shape<input id="shapeText" value="${esc(state.format.shapeText)}" placeholder="e.g. square"></label>
    <label>Optional ratio<select id="ratioChoice">
      <option value="">Add ratio (optional)</option>
      ${state.ratios.map(ratio => `<option value="${esc(ratio)}"${state.format.ratioChoice === ratio ? " selected" : ""}>${esc(ratio)}</option>`).join("")}
      <option value="custom"${custom ? " selected" : ""}>Custom ratio…</option>
    </select></label>
    ${custom ? `<label class="format-custom-ratio">Custom ratio<input id="customRatio" value="${esc(state.format.customRatio)}" placeholder="e.g. 5:3" inputmode="decimal"></label>` : ""}
    <button id="lockFormat" aria-label="Lock in flag shape and ratio">✓</button>
  </div>`;
}

function lineDescription(line) {
  // Placeholders like "(orientation)" mark missing parts; they aren't words the player typed
  const unknown = (line.result.unrecognised || []).map(item => item.text)
    .filter(text => text && !text.startsWith("("));
  return unknown.length ? `<small>Not recognized: ${esc(unknown.join(", "))}</small>` : "";
}

function colorOptions(token) {
  let colors = state.colorPalette.filter(color => color.family === token.family);
  if (token.shade === "light") colors = colors.filter(color => color.lightness >= 0.55);
  if (token.shade === "dark") colors = colors.filter(color => color.lightness <= 0.45);
  if (!colors.length) colors = state.colorPalette.filter(color => color.family === token.family);
  return colors.slice().sort((a, b) => b.lightness - a.lightness || a.hex.localeCompare(b.hex));
}

function renderColorControls(input, container, targetKey, onChange) {
  const tokens = colorTokens(input.value);
  if (!tokens.length) {
    container.innerHTML = "";
    if (state.activeColor && state.activeColor.target === targetKey) state.activeColor = null;
    return;
  }
  let active = state.activeColor && state.activeColor.target === targetKey
    ? tokens.find(token => token.start === state.activeColor.start)
    : null;
  if (!active) {
    active = tokens[0];
  }
  const previous = state.activeColor;
  const shade = active.source.startsWith("#") && previous && previous.target === targetKey &&
    previous.start === active.start && previous.family === active.family
    ? previous.shade
    : active.shade;
  active = { ...active, shade };
  state.activeColor = { target: targetKey, start: active.start, shade: active.shade, family: active.family };
  const choices = colorOptions(active);
  container.innerHTML = `
    <div class="color-tokens">
      ${tokens.map(token => `<button type="button" class="color-token${token.start === active.start ? " active" : ""}"
        data-color-start="${token.start}" aria-label="Edit ${esc(token.source)} colour">
        <span class="color-dot" style="--swatch:${esc(token.hex)}"><span class="color-pencil">✎</span></span>
        <span>${esc(token.source)}</span>
      </button>`).join("")}
    </div>
    <div class="color-range" aria-label="Choose a ${esc(active.shade ? active.shade + " " : "")}${esc(active.family)} shade">
      <span class="color-range-label">Light</span>
      ${choices.map(color => `<button type="button" class="color-choice${color.hex === active.hex ? " selected" : ""}"
        data-color-hex="${esc(color.hex)}" style="--swatch:${esc(color.hex)}" title="${esc(color.hex)}"
        aria-label="Use ${esc(color.hex)}"></button>`).join("")}
      <span class="color-range-label">Dark</span>
    </div>`;
  container.querySelectorAll("[data-color-start]").forEach(button => {
    button.onclick = () => {
      state.activeColor = { target: targetKey, start: Number(button.dataset.colorStart) };
      renderColorControls(input, container, targetKey, onChange);
    };
  });
  container.querySelectorAll("[data-color-hex]").forEach(button => {
    button.onclick = () => {
      const current = colorTokens(input.value).find(token => token.start === state.activeColor.start);
      if (!current) return;
      const hex = button.dataset.colorHex;
      input.value = input.value.slice(0, current.start) + hex + input.value.slice(current.end);
      input.setSelectionRange(current.start + hex.length, current.start + hex.length);
      onChange(input.value);
    };
  });
}

const SLOT_CATEGORIES = new Set(["colour", "orientation", "division", "position", "size", "quantity", "charge", "shape", "arrangement"]);

// Find the recognised words in a line, keeping their positions in the text
function lineHits(text) {
  const index = new Map();
  state.vocabulary.forEach(concept => concept.terms.forEach(term => {
    const key = term.toLowerCase();
    if (!index.has(key)) index.set(key, concept);
  }));
  const words = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(text))) {
    words.push({ start: m.index, norm: m[0].replace(/[,;.]+$/, "").toLowerCase() });
  }
  const hits = [];
  for (let i = 0; i < words.length;) {
    let matched = null, span = 0;
    for (let k = Math.min(3, words.length - i); k >= 1; k--) {
      const concept = index.get(words.slice(i, i + k).map(w => w.norm).join(" "));
      if (concept && SLOT_CATEGORIES.has(concept.category)) { matched = concept; span = k; break; }
    }
    if (matched) {
      const first = words[i], last = words[i + span - 1];
      hits.push({ start: first.start, end: last.start + last.norm.length, concept: matched });
      i += span;
    } else {
      i += 1;
    }
  }
  return hits;
}

// Other words in the same group: the choices offered when a pill is tapped
function slotAlternatives(concept) {
  if (concept.category === "modifier") return [];
  let pool = state.vocabulary.filter(c => c.category === concept.category && c.id !== concept.id);
  if (concept.category === "position") {
    const key = ["side", "slot", "relation", "anchor"].find(k => concept.attributes && concept.attributes[k]);
    if (key) pool = pool.filter(c => c.attributes && c.attributes[key]);
  }
  if (concept.category === "size") pool = pool.filter(c => !!c.attributes.full === !!concept.attributes.full);
  return pool;
}

// Detail words offered by the "+" button
function detailTerms() {
  return state.vocabulary
    .filter(c => c.category === "modifier" || c.category === "size")
    .map(c => c.terms[0]);
}

function slotTextMarkup(line) {
  const text = line.text;
  let out = "", cursor = 0;
  lineHits(text).forEach((hit, index) => {
    out += esc(text.slice(cursor, hit.start));
    const active = state.openSlot && state.openSlot.lineId === line.id && state.openSlot.index === index;
    out += `<button class="slot-pill${active ? " active" : ""}" data-slot="${esc(line.id)}" data-slot-index="${index}">${esc(text.slice(hit.start, hit.end))}</button>`;
    cursor = hit.end;
  });
  return out + esc(text.slice(cursor));
}

function slotPanelMarkup(line) {
  const open = state.openSlot;
  if (!open || open.lineId !== line.id) return "";
  const attr = `data-line-id="${esc(line.id)}"`;
  if (open.index === "add") {
    return `<div class="alt-row">${detailTerms().map(term =>
      `<button class="alt-chip" data-insert="${esc(term)}" ${attr}>+ ${esc(term)}</button>`).join("")}</div>`;
  }
  const hit = lineHits(line.text)[open.index];
  if (!hit) return "";
  const alternatives = slotAlternatives(hit.concept).map(concept =>
    `<button class="alt-chip" data-replace="${esc(concept.terms[0])}" data-start="${hit.start}" data-end="${hit.end}" ${attr}>${esc(concept.terms[0])}</button>`
  ).join("");
  return `<div class="alt-row">${alternatives}<button class="alt-chip remove" data-start="${hit.start}" data-end="${hit.end}" data-replace="" ${attr}>Remove</button></div>`;
}

function lineMarkup(line, displayIndex, count) {
  if (state.editingId === line.id) {
    return `<div class="game-line">
      <div class="wrap line-edit">
        <textarea class="edit-line-input" data-line-id="${esc(line.id)}" aria-label="Edit description">${esc(state.editText)}</textarea>
        <div class="suggest hidden"></div>
        <div class="game-color-controls" data-color-editor="${esc(line.id)}"></div>
      </div>
      <div class="line-tools">
        <button data-save-line="${esc(line.id)}" aria-label="Lock edited description">✓</button>
        <button class="secondary" data-cancel-line="${esc(line.id)}" aria-label="Cancel editing">×</button>
      </div>
    </div>`;
  }
  return `<div class="game-line">
    <div class="game-line-text">${slotTextMarkup(line)}${lineDescription(line)}${slotPanelMarkup(line)}</div>
    <div class="line-tools">
      <button class="secondary add-detail" data-add-detail="${esc(line.id)}" aria-label="Add detail">+</button>
      <button class="secondary" data-move="up" data-line-id="${esc(line.id)}" aria-label="Move line up" ${displayIndex === 0 ? "disabled" : ""}>↑</button>
      <button class="secondary" data-move="down" data-line-id="${esc(line.id)}" aria-label="Move line down" ${displayIndex === count - 1 ? "disabled" : ""}>↓</button>
      <button class="secondary" data-edit-line="${esc(line.id)}" aria-label="Edit description">✎</button>
      <button class="danger" data-delete-line="${esc(line.id)}" aria-label="Delete description">×</button>
    </div>
  </div>`;
}

function renderLines() {
  const lines = state.lines.slice().reverse();
  const formatLine = state.format.locked
    ? `<div class="game-line format-locked">
        <div class="game-line-text"><strong>Flag shape</strong><br>${esc(state.format.shapeText)} flag${state.format.ratio ? ` · ${esc(state.format.ratio)}` : ""}</div>
        <div class="line-tools"><button class="secondary" id="editFormat" aria-label="Edit flag shape and ratio">✎</button></div>
      </div>`
    : "";
  $("lineEntry").innerHTML = state.format.locked
    ? `<div class="line-entry">
        <div class="wrap">
          <textarea id="newLine" placeholder="Describe one part of the flag, e.g. three horizontal stripes, red, white, blue" aria-label="Describe the next part">${esc(state.newText)}</textarea>
          <div id="newSuggest" class="suggest hidden"></div>
          <div id="newColorControls" class="game-color-controls"></div>
        </div>
        <button id="lockLine" aria-label="Lock in description">✓</button>
      </div>`
    : '<p class="muted">Lock in the shape and ratio to start describing the flag.</p>';
  $("lockedLines").innerHTML = lines.map((line, index) =>
    lineMarkup(line, index, lines.length)).join("") + formatLine;
}

function fieldMarkup(field) {
  return FlagParser.leaves(field).map(rect => {
    const colour = FlagParser.colourHex(rect.colour);
    if (!colour) return "";
    return `<rect x="${rect.x * 300}" y="${rect.y * 200}" width="${rect.w * 300}" height="${rect.h * 200}" fill="${esc(colour)}"/>`;
  }).join("");
}

function flagPath(shape) {
  if (shape === "pennant") return "M0 0 L300 100 L0 200 Z";
  if (shape === "swallowtail") return "M0 0 H300 L260 100 L300 200 H0 Z";
  return "M0 0 H300 V200 H0 Z";
}

function renderFlagSVG(options) {
  const ratioText = validRatio(options.ratio) ? options.ratio : "3:2";
  const [ratioWidth, ratioHeight] = ratioText.split(":").map(Number);
  const ratio = ratioWidth / ratioHeight;
  const flagWidth = ratio >= 1 ? 86 : 86 * ratio;
  const flagHeight = ratio >= 1 ? 86 / ratio : 86;
  const x = (100 - flagWidth) / 2;
  const y = (100 - flagHeight) / 2;
  const shape = options.shape === "pennant" || options.shape === "swallowtail"
    ? options.shape : "rectangle";
  const path = flagPath(shape);
  const clipId = `clip-${options.id}`;
  const layers = options.layers.map(layer =>
    `${fieldMarkup(layer.field)}${(layer.overlays || []).map(o => FlagRenderer.overlaySVG(o, 300, 200)).join("")}`
  ).join("");
  return `<svg viewBox="0 0 100 100" role="img" aria-label="${esc(options.label)}">
    <svg x="${x}" y="${y}" width="${flagWidth}" height="${flagHeight}" viewBox="0 0 300 200" preserveAspectRatio="none">
      <defs><clipPath id="${esc(clipId)}"><path d="${path}"/></clipPath></defs>
      <g clip-path="url(#${esc(clipId)})">${layers}</g>
      <path d="${path}" fill="none" stroke="#64717c" stroke-width="2"/>
    </svg>
  </svg>`;
}

function renderPreview() {
  const shape = state.format.locked ? state.format.shape : parsedShape(state.format.shapeText || "rectangle");
  const ratio = previewRatio();
  const layers = currentResults().map(result => ({
    field: result.record.field,
    overlays: result.record.overlays || []
  }));
  $("flagStage").innerHTML = renderFlagSVG({
    id: "player-preview",
    label: "Your flag as currently described",
    ratio,
    shape,
    layers
  });
}

function currentResults() {
  const results = state.lines.map(line => {
    if (line.id !== state.editingId) return line.result;
    return state.editText.trim()
      ? FlagParser.parse(state.editText, state.vocabulary)
      : { record: { field: null, overlays: [] } };
  });
  if (state.newText.trim()) results.push(FlagParser.parse(state.newText, state.vocabulary));
  return results;
}

function scoreSummary() {
  if (!state.target) return;
  // No score while the player is still describing; it's shown only once they submit (reveal)
  if (!state.revealed) {
    $("scoreSummary").textContent = "";
    return;
  }
  const shape = state.format.locked ? state.format.shape : parsedShape(state.format.shapeText);
  const results = currentResults();
  const score = FlagParser.scoreGame(state.target, {
    format: { shape, ratio: scoringRatio(shape) },
    fieldLayers: results.map(result => result.record.field),
    overlays: results.flatMap(result => result.record.overlays || [])
  });
  $("scoreSummary").textContent = `Match: ${score.pct}%`;
}

function showAnswer() {
  if (!state.target) return;
  state.revealed = true;
  scoreSummary();
  renderAnswer();
  $("revealButton").textContent = "Answer revealed";
  $("revealButton").disabled = true;
}

function renderAnswer() {
  const panel = $("answerPanel");
  if (!state.revealed || !state.target) {
    panel.classList.add("hidden");
    panel.innerHTML = "";
    return;
  }
  panel.classList.remove("hidden");
  panel.innerHTML = `<h3>Today's flag: ${esc(state.target.country)}</h3>
    <div id="answerFlag" class="flag-stage"></div>
    <p>The flag was selected for ${esc(state.day.toISOString().slice(0, 10))} (UTC).</p>`;
  $("answerFlag").innerHTML = renderFlagSVG({
    id: "target-answer",
    label: `Answer: ${state.target.country}`,
    ratio: state.target.format && state.target.format.ratio,
    shape: state.target.format && state.target.format.shape,
    layers: [{ field: state.target.field, overlays: state.target.overlays || [] }]
  });
}

function render() {
  $("formatRow").innerHTML = formatMarkup();
  document.querySelector(".format-section").classList.toggle("hidden", state.format.locked);
  renderLines();
  renderPreview();
  scoreSummary();
  renderAnswer();
  $("revealButton").disabled = !state.target || state.revealed;
  bindFormatControls();
  bindLineControls();
  bindSlotControls();
}

function bindFormatControls() {
  const shape = $("shapeText");
  if (shape) shape.oninput = () => {
    state.format.shapeText = shape.value;
    renderPreview();
    scoreSummary();
  };
  const ratio = $("ratioChoice");
  if (ratio) ratio.onchange = () => {
    state.format.ratioChoice = ratio.value;
    render();
  };
  const customRatio = $("customRatio");
  if (customRatio) customRatio.oninput = () => {
    state.format.customRatio = customRatio.value;
    renderPreview();
    scoreSummary();
  };
  const lock = $("lockFormat");
  if (lock) lock.onclick = () => {
    if (!state.format.shapeText.trim()) {
      setStatus("Enter a flag shape before locking this line.", true);
      return;
    }
    if (state.format.ratioChoice === "custom" && !validRatio(state.format.customRatio)) {
      setStatus("Enter a valid custom ratio, such as 5:3.", true);
      return;
    }
    state.format.shape = parsedShape(state.format.shapeText);
    state.format.ratio = selectedRatio() || (state.format.shape === "square" ? "1:1" : "");
    if (!state.format.ratioChoice && state.format.shape === "square") state.format.ratioChoice = "1:1";
    state.format.locked = true;
    setStatus("Describe the flag one line at a time.");
    render();
    $("newLine").focus();
  };
  const edit = $("editFormat");
  if (edit) edit.onclick = () => {
    state.format.locked = false;
    render();
  };
}

function suggestionsFor(text, caret) {
  const before = text.slice(0, caret);
  const linePrefix = before.slice(before.lastIndexOf("\n") + 1);
  const trimmed = linePrefix.replace(/^\s+/, "");
  const partialMatch = linePrefix.match(/[a-z0-9\-\/#]*$/i);
  const partial = partialMatch ? partialMatch[0].toLowerCase() : "";
  const items = [];
  if (trimmed.length >= 2) {
    for (const snippet of FlagParser.SNIPPETS) {
      if (snippet.startsWith(trimmed.toLowerCase()) && snippet !== trimmed.toLowerCase()) {
        items.push({ label: snippet, note: "phrase", replaceLen: trimmed.length, insert: snippet });
      }
    }
  }
  if (partial.length >= 2) {
    const seen = new Set();
    for (const concept of state.vocabulary) for (const term of concept.terms) {
      const lower = term.toLowerCase();
      if (lower.startsWith(partial) && lower !== partial && !seen.has(lower)) {
        seen.add(lower);
        items.push({ label: term, note: concept.category, replaceLen: partial.length, insert: term });
      }
    }
  }
  return items.slice(0, 8);
}

function attachAutocomplete(input, box, onChange, onEnter) {
  let items = [];
  let index = 0;
  const hide = () => {
    box.classList.add("hidden");
    box.innerHTML = "";
    items = [];
    index = 0;
  };
  const accept = choice => {
    const suggestion = items[choice];
    if (!suggestion) return;
    const caret = input.selectionStart;
    const start = caret - suggestion.replaceLen;
    input.value = input.value.slice(0, start) + suggestion.insert + input.value.slice(caret);
    const nextCaret = start + suggestion.insert.length;
    input.setSelectionRange(nextCaret, nextCaret);
    onChange(input.value);
    hide();
    input.focus();
  };
  const draw = () => {
    if (!items.length) return hide();
    box.innerHTML = items.map((item, i) =>
      `<div class="${i === index ? "on" : ""}" data-suggestion="${i}"><span>${esc(item.label)}</span><small>${esc(item.note)}</small></div>`
    ).join("") + '<div class="hint">Tab to complete · ↑↓ to choose · Esc to close</div>';
    box.classList.remove("hidden");
    box.querySelectorAll("[data-suggestion]").forEach(row => {
      row.onmousedown = event => {
        event.preventDefault();
        accept(Number(row.dataset.suggestion));
      };
    });
  };
  const refresh = () => {
    if (document.activeElement !== input) return hide();
    items = suggestionsFor(input.value, input.selectionStart);
    index = 0;
    draw();
  };
  input.addEventListener("input", () => { onChange(input.value); refresh(); });
  input.addEventListener("click", refresh);
  input.addEventListener("keyup", event => {
    if (!["ArrowDown", "ArrowUp", "Tab", "Enter", "Escape"].includes(event.key)) refresh();
  });
  input.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      onEnter();
      return;
    }
    if (!items.length || box.classList.contains("hidden")) return;
    if (event.key === "Tab") {
      event.preventDefault();
      accept(index);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      index = (index + 1) % items.length;
      draw();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      index = (index - 1 + items.length) % items.length;
      draw();
    } else if (event.key === "Escape") {
      event.preventDefault();
      hide();
    }
  });
  input.addEventListener("blur", () => setTimeout(hide, 150));
}

function updateDescriptionInput(input, colorContainer, targetKey, value) {
  if (targetKey === "new") state.newText = value;
  else state.editText = value;
  renderPreview();
  scoreSummary();
  const onChange = next => updateDescriptionInput(input, colorContainer, targetKey, next);
  renderColorControls(input, colorContainer, targetKey, onChange);
}

function lockNewLine() {
  const input = $("newLine");
  if (!input || !input.value.trim()) {
    setStatus("Describe one part of the flag before locking the line.", true);
    return;
  }
  const text = input.value.trim();
  state.lines.push({
    id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    text,
    result: FlagParser.parse(text, state.vocabulary)
  });
  state.newText = "";
  state.activeColor = null;
  setStatus("Line added to the flag.");
  render();
  $("newLine").focus();
}

function saveEditedLine(id, value) {
  const line = state.lines.find(item => item.id === id);
  if (!line || !value.trim()) {
    setStatus("A locked description cannot be empty.", true);
    return;
  }
  line.text = value.trim();
  line.result = FlagParser.parse(line.text, state.vocabulary);
  state.editingId = null;
  state.editText = "";
  state.activeColor = null;
  render();
}

function replaceLineText(lineId, start, end, replacement) {
  const line = state.lines.find(item => item.id === lineId);
  if (!line) return;
  const joined = (line.text.slice(0, start) + replacement + line.text.slice(end)).replace(/ {2,}/g, " ");
  line.text = joined.trim();
  line.result = FlagParser.parse(line.text, state.vocabulary);
  state.openSlot = null;
  render();
}

function bindSlotControls() {
  document.querySelectorAll("[data-slot]").forEach(button => {
    button.onclick = () => {
      const lineId = button.dataset.slot, index = Number(button.dataset.slotIndex);
      const same = state.openSlot && state.openSlot.lineId === lineId && state.openSlot.index === index;
      state.openSlot = same ? null : { lineId, index };
      render();
    };
  });
  document.querySelectorAll("[data-add-detail]").forEach(button => {
    button.onclick = () => {
      const lineId = button.dataset.addDetail;
      const same = state.openSlot && state.openSlot.lineId === lineId && state.openSlot.index === "add";
      state.openSlot = same ? null : { lineId, index: "add" };
      render();
    };
  });
  document.querySelectorAll("[data-insert]").forEach(button => {
    button.onclick = () => {
      const line = state.lines.find(item => item.id === button.dataset.lineId);
      if (!line) return;
      replaceLineText(line.id, line.text.length, line.text.length, " " + button.dataset.insert);
    };
  });
  document.querySelectorAll("[data-replace]").forEach(button => {
    button.onclick = () => replaceLineText(button.dataset.lineId, Number(button.dataset.start), Number(button.dataset.end), button.dataset.replace);
  });
}

function bindLineControls() {
  document.querySelectorAll("[data-move]").forEach(button => {
    button.onclick = () => {
      const index = state.lines.findIndex(line => line.id === button.dataset.lineId);
      const next = index + (button.dataset.move === "up" ? 1 : -1);
      if (index < 0 || next < 0 || next >= state.lines.length) return;
      [state.lines[index], state.lines[next]] = [state.lines[next], state.lines[index]];
      render();
    };
  });
  document.querySelectorAll("[data-edit-line]").forEach(button => {
    button.onclick = () => {
      state.editingId = button.dataset.editLine;
      const line = state.lines.find(item => item.id === state.editingId);
      state.editText = line ? line.text : "";
      render();
    };
  });
  document.querySelectorAll("[data-delete-line]").forEach(button => {
    button.onclick = () => {
      state.lines = state.lines.filter(line => line.id !== button.dataset.deleteLine);
      render();
    };
  });
  document.querySelectorAll("[data-cancel-line]").forEach(button => {
    button.onclick = () => {
      state.editingId = null;
      state.editText = "";
      state.activeColor = null;
      render();
    };
  });
  document.querySelectorAll("[data-save-line]").forEach(button => {
    button.onclick = () => {
      const input = [...document.querySelectorAll(".edit-line-input")]
        .find(item => item.dataset.lineId === button.dataset.saveLine);
      if (input) saveEditedLine(button.dataset.saveLine, input.value);
    };
  });
  document.querySelectorAll(".edit-line-input").forEach(input => {
    const box = input.parentElement.querySelector(".suggest");
    const colorContainer = input.parentElement.querySelector(".game-color-controls");
    const targetKey = `edit-${input.dataset.lineId}`;
    const onChange = value => updateDescriptionInput(input, colorContainer, targetKey, value);
    renderColorControls(input, colorContainer, targetKey, onChange);
    attachAutocomplete(input, box, onChange, () => saveEditedLine(input.dataset.lineId, input.value));
  });
  const newLine = $("newLine");
  if (newLine) {
    const onChange = value => updateDescriptionInput(newLine, $("newColorControls"), "new", value);
    renderColorControls(newLine, $("newColorControls"), "new", onChange);
    attachAutocomplete(newLine, $("newSuggest"), onChange, lockNewLine);
    $("lockLine").onclick = lockNewLine;
  }
}

function setStatus(text, isError) {
  const status = $("gameStatus");
  status.textContent = text;
  status.classList.toggle("error", !!isError);
}

async function init() {
  $("revealButton").onclick = showAnswer;
  try {
    const response = await fetch(new URL("flags.json", document.baseURI), { cache: "no-cache" });
    if (!response.ok) throw new Error(`Could not load flags.json (${response.status}).`);
    const data = await response.json();
    if (!data || !Array.isArray(data.flags)) throw new Error("flags.json does not contain a flags array.");
    state.flags = data.flags.filter(flag => flag && flag.id && flag.country && flag.format);
    if (!state.flags.length) throw new Error("flags.json contains no usable flag records.");
    state.vocabulary = gameVocabulary(state.flags);
    state.day = utcDate();
    state.target = selectDailyFlag(state.flags, state.day);
    state.ratios = [...new Set(["1:1", ...state.flags.map(flag => flag.format.ratio).filter(validRatio)])]
      .sort((a, b) => {
        const [aw, ah] = a.split(":").map(Number);
        const [bw, bh] = b.split(":").map(Number);
        return aw / ah - bw / bh;
      });
    $("challengeDate").textContent = `Today's flag · ${state.day.toISOString().slice(0, 10)} UTC`;
    $("challengeName").textContent = state.target.country;
    setStatus("Choose a shape and ratio, then build the flag one line at a time.");
    render();
  } catch (error) {
    setStatus(error.message || "Unable to load the daily flag data.", true);
    $("challengeDate").textContent = "Challenge unavailable";
    $("challengeName").textContent = "Could not load today's flag";
    $("formatRow").innerHTML = "";
    $("lineEntry").innerHTML = "";
  }
}

init();
