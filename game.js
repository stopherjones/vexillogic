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
  revealed: false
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
  const unknown = (line.result.unrecognised || []).map(item => item.text).filter(Boolean);
  return unknown.length ? `<small>Not recognized: ${esc(unknown.join(", "))}</small>` : "";
}

function lineMarkup(line, displayIndex, count) {
  if (state.editingId === line.id) {
    return `<div class="game-line">
      <div class="wrap line-edit">
        <textarea class="edit-line-input" data-line-id="${esc(line.id)}" aria-label="Edit description">${esc(state.editText)}</textarea>
        <div class="suggest hidden"></div>
      </div>
      <div class="line-tools">
        <button data-save-line="${esc(line.id)}" aria-label="Lock edited description">✓</button>
        <button class="secondary" data-cancel-line="${esc(line.id)}" aria-label="Cancel editing">×</button>
      </div>
    </div>`;
  }
  return `<div class="game-line">
    <div class="game-line-text">${esc(line.text)}${lineDescription(line)}</div>
    <div class="line-tools">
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
  $("lockedLines").innerHTML = lines.map((line, index) =>
    lineMarkup(line, index, lines.length)).join("") + formatLine;
  $("lineEntry").innerHTML = state.format.locked
    ? `<div class="line-entry">
        <div class="wrap">
          <textarea id="newLine" placeholder="Describe one part of the flag, e.g. three horizontal stripes, red, white, blue" aria-label="Describe the next part">${esc(state.newText)}</textarea>
          <div id="newSuggest" class="suggest hidden"></div>
        </div>
        <button id="lockLine" aria-label="Lock in description">✓</button>
      </div>`
    : '<p class="muted">Lock in the shape and ratio to start describing the flag.</p>';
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
  const layers = state.lines.map(line => ({
    field: line.result.record.field,
    overlays: line.result.record.overlays || []
  }));
  $("flagStage").innerHTML = renderFlagSVG({
    id: "player-preview",
    label: "Your flag as currently described",
    ratio,
    shape,
    layers
  });
}

function scoreSummary() {
  if (!state.target) return;
  const shape = state.format.locked ? state.format.shape : parsedShape(state.format.shapeText);
  const score = FlagParser.scoreGame(state.target, {
    format: { shape, ratio: scoringRatio(shape) },
    fieldLayers: state.lines.map(line => line.result.record.field),
    overlays: state.lines.flatMap(line => line.result.record.overlays || [])
  });
  $("scoreSummary").textContent = `Current match: ${score.pct}%`;
}

function showAnswer() {
  if (!state.target) return;
  state.revealed = true;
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

function attachAutocomplete(input, box, onChange) {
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
    if (!items.length || box.classList.contains("hidden")) return;
    if (event.key === "Tab" || event.key === "Enter") {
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
    button.onclick = () => { state.editingId = null; state.editText = ""; render(); };
  });
  document.querySelectorAll("[data-save-line]").forEach(button => {
    button.onclick = () => {
      const line = state.lines.find(item => item.id === button.dataset.saveLine);
      const input = document.querySelector(`.edit-line-input[data-line-id="${CSS.escape(button.dataset.saveLine)}"]`);
      if (!line || !input || !input.value.trim()) return;
      line.text = input.value.trim();
      line.result = FlagParser.parse(line.text, state.vocabulary);
      state.editingId = null;
      state.editText = "";
      render();
    };
  });
  document.querySelectorAll(".edit-line-input").forEach(input => {
    const box = input.parentElement.querySelector(".suggest");
    attachAutocomplete(input, box, value => { state.editText = value; });
  });
  const newLine = $("newLine");
  if (newLine) {
    attachAutocomplete(newLine, $("newSuggest"), value => { state.newText = value; });
    $("lockLine").onclick = () => {
      const text = newLine.value.trim();
      if (!text) {
        setStatus("Describe one part of the flag before locking the line.", true);
        return;
      }
      state.lines.push({
        id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        text,
        result: FlagParser.parse(text, state.vocabulary)
      });
      state.newText = "";
      setStatus("Line added to the flag.");
      render();
      $("newLine").focus();
    };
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
    state.day = utcDate();
    state.target = selectDailyFlag(state.flags, state.day);
    state.ratios = [...new Set(["1:1", ...state.flags.map(flag => flag.format.ratio).filter(Boolean)])]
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
