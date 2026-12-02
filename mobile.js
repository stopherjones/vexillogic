/* Touch layer: chip bar above the keyboard, pinned flag while typing, and keyboard-aware placement. */
(function () {
  const mobileQuery = window.matchMedia("(max-width: 720px), (pointer: coarse) and (max-width: 1024px)");
  if (!mobileQuery.matches) return;

  const root = document.documentElement;
  root.classList.add("touch-ui");

  // Words that shape a line but aren't the content being remembered
  const STRUCTURE_WORDS = ["stripes", "horizontal", "vertical", "equal", "over", "under",
                           "width", "at the hoist", "at the fly", "field", "background"];

  const bar = document.createElement("div");
  bar.id = "chipBar";
  bar.className = "chip-bar hidden";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Suggestions");
  document.body.appendChild(bar);

  let active = null;      // the textarea being typed into
  let hideTimer = null;

  const isDescription = el => el && el.tagName === "TEXTAREA" &&
    (el.id === "newLine" || el.classList.contains("edit-line-input"));

  // Chips use the game's own suggestion logic, so they match the desktop dropdown
  function chipsFor(input) {
    const text = input.value;
    const caret = input.selectionStart;
    const before = text.slice(0, caret);
    const linePrefix = before.slice(before.lastIndexOf("\n") + 1);
    const trimmed = linePrefix.replace(/^\s+/, "");

    let items = typeof suggestionsFor === "function" ? suggestionsFor(text, caret) : [];
    items = items.map(item => ({ ...item, kind: item.note === "phrase" ? "phrase" : "term" }));

    // With nothing typed yet on this line, offer structure words as starting points
    if (!trimmed.length) {
      items = STRUCTURE_WORDS.map(word => ({
        label: word, note: "structure", replaceLen: 0, insert: word, kind: "structure"
      }));
    }
    return items.slice(0, 10);
  }

  function applyChip(input, item) {
    const caret = input.selectionStart;
    const start = caret - item.replaceLen;
    const needsSpace = start > 0 && !/\s/.test(input.value[start - 1]) && item.replaceLen === 0;
    // Word chips finish with a space, so the next word starts cleanly; phrases are complete as they are
    const insert = (needsSpace ? " " : "") + item.insert + (item.kind === "phrase" ? "" : " ");
    input.value = input.value.slice(0, start) + insert + input.value.slice(caret);
    const pos = start + insert.length;
    input.setSelectionRange(pos, pos);
    // Fire the same event the keyboard does, so the game updates its state and preview
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
  }

  function drawBar() {
    if (!active) return hideBar();
    const chips = chipsFor(active);
    if (!chips.length) return hideBar();
    bar.innerHTML = "";
    chips.forEach(item => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = item.kind;
      button.textContent = item.label;
      // mousedown keeps focus on the textarea, so the keyboard doesn't close
      button.addEventListener("pointerdown", e => e.preventDefault());
      button.addEventListener("click", () => applyChip(active, item));
      bar.appendChild(button);
    });
    bar.classList.remove("hidden");
    root.classList.add("has-bar");
    placeBar();
  }

  function hideBar() {
    bar.classList.add("hidden");
    bar.innerHTML = "";
    root.classList.remove("has-bar");
  }

  // Keep the bar above the on-screen keyboard
  function placeBar() {
    const vv = window.visualViewport;
    const keyboard = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
    root.style.setProperty("--kb", keyboard + "px");
  }

  document.addEventListener("focusin", e => {
    if (!isDescription(e.target)) return;
    clearTimeout(hideTimer);
    active = e.target;
    root.classList.add("is-typing");
    e.target.enterKeyHint = "done";
    drawBar();
  });

  document.addEventListener("focusout", e => {
    if (!isDescription(e.target)) return;
    hideTimer = setTimeout(() => {
      active = null;
      root.classList.remove("is-typing");
      hideBar();
    }, 200);
  });

  document.addEventListener("input", e => {
    if (isDescription(e.target)) { active = e.target; drawBar(); }
  });

  document.addEventListener("click", e => {
    if (isDescription(e.target)) { active = e.target; drawBar(); }
  });

  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", placeBar);
    window.visualViewport.addEventListener("scroll", placeBar);
  }
  window.addEventListener("resize", placeBar);
})();
