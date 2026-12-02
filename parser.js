/* Flag description parser: engine only, no DOM.
   v3: base field as a tree of regions, overlays as ordered layers with fimbriation,
   and layer-by-layer scoring. */
(function (root) {
  const WORDS = { one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10,
                  eleven:11, twelve:12, thirteen:13 };
  const STOP = new Set(['a','an','the','of','in','on','at','to','is','are','it','its','has','have',
                        'appear','appears','should','be','there','this','that','from','by','for','or',
                        'also','where','which','standard','plain','flag','s','side','width','clockwise']);
  const DEG = new Set(['deg','degree','degrees']);
  const CATEGORIES = ['colour','field','shape','orientation','division','position','size','charge','modifier','quantity'];
  const GREY = '#d9d9d9';
  const NAMED_HEX = { red:'#CE1126', green:'#009246', white:'#FFFFFF', black:'#000000', blue:'#003893',
                      yellow:'#FCD116', gold:'#FFD700', orange:'#FF7F1A' };
  const colourHex = v => !v ? null : (/^#/.test(v) ? v : (NAMED_HEX[v] || null));
  function colourSimilarity(a, b) {
    if (!a || !b) return 0;
    if (String(a).toLowerCase() === String(b).toLowerCase()) return 1;
    const toRgb = value => {
      const hex = colourHex(String(value).toLowerCase());
      if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return null;
      return [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16));
    };
    const first = toRgb(a), second = toRgb(b);
    if (!first || !second) return 0;
    const distance = Math.sqrt(first.reduce((sum, channel, index) =>
      sum + Math.pow(channel - second[index], 2), 0));
    return Math.max(0, 1 - Math.max(0, distance - 18) / 180);
  }

  // [category, name, terms, attributes]
  const SEED = [
    ['colour','red',['red'],{}], ['colour','green',['green'],{}], ['colour','white',['white'],{}],
    ['colour','black',['black'],{}], ['colour','blue',['blue'],{}], ['colour','yellow',['yellow'],{}],
    ['colour','gold',['gold','golden'],{}], ['colour','orange',['orange'],{}],
    ['field','field',['field','background','ground'],{}],
    ['shape','rectangle',['rectangle','rectangular'],{}], ['shape','square',['square'],{}],
    ['shape','pennant',['pennant','pennon'],{}], ['shape','swallowtail',['swallowtail'],{}],
    ['orientation','horizontal',['horizontal','horizontally'],{}],
    ['orientation','vertical',['vertical','vertically'],{}],
    ['orientation','diagonal',['diagonal','diagonally'],{}],
    ['division','stripe',['stripe','stripes','band','bands','division','divisions'],{}],
    ['division','halves',['halves','half'],{count:2, equal:true}],
    ['position','above',['above','over'],{relation:'above'}],
    ['position','below',['below','under'],{relation:'below'}],
    ['position','top',['top','upper'],{slot:'top'}],
    ['position','bottom',['bottom','lower'],{slot:'bottom'}],
    ['position','hoist',['hoist','left'],{side:'left'}],
    ['position','fly',['fly','right'],{side:'right'}],
    ['position','centre',['centre','center','middle','central'],{anchor:'centre'}],
    ['size','one third',['one third','a third'],{value:1/3}],
    ['size','two thirds',['two thirds'],{value:2/3}],
    ['size','one half',['one half'],{value:0.5}],
    ['size','full',['full'],{full:true}],
    ['charge','star',['star','stars'],{}], ['charge','crescent',['crescent'],{}],
    ['charge','cross',['cross'],{}], ['charge','disc',['disc','circle'],{}],
    ['charge','sun',['sun'],{}], ['charge','pall',['pall','y-shape'],{}],
    ['charge','triangle',['triangle'],{}], ['charge','saltire',['saltire'],{}],
    ['charge','chevron',['chevron'],{}],
    ['charge','union jack',['union jack'],{composite:'union-jack', defaultPoint:'canton', defaultSize:0.5}],
    ['arrangement','southern cross',['southern cross'],{layout:'southern-cross'}],
    ['modifier','equal',['equal','equally'],{equal:true}],
    ['modifier','alternating',['alternating','alternate','alternately'],{alternating:true}],
    ['modifier','rotated',['rotated'],{rotated:true}],
    ['modifier','fimbriated',['fimbriated','fimbrated'],{fimbriated:true}],
    ['modifier','double width',['double width','double-width'],{weight:2}],
    ['modifier','five-pointed',['five-pointed'],{points:5}],
    ['modifier','six-pointed',['six-pointed'],{points:6}],
    ['modifier','eight-pointed',['eight-pointed'],{points:8}]
  ];
  Object.entries(WORDS).forEach(([w, n]) => SEED.push(['quantity', w, [w], { value:n }]));

  function seedVocabulary() {
    return SEED.map(([category, name, terms, attributes], i) => ({
      id: 'seed_' + i, category, name, terms: [...terms], attributes: { ...attributes }, source: 'built-in'
    }));
  }

  function tokenise(text) {
    const out = [];
    const re = /#[0-9a-f]{6}\b|\d+\/\d+|\d+(?:\.\d+)?(?::\d+(?:\.\d+)?)?|[a-z][a-z\-]*|[,;.\n]/gi;
    let m;
    while ((m = re.exec(String(text || '')))) {
      const t = m[0].toLowerCase();
      out.push({ text: t === '\n' ? '.' : t, punct: /^[,;.\n]$/.test(t) });
    }
    return out;
  }

  function buildIndex(vocab) {
    const idx = new Map();
    for (const c of vocab) for (const t of c.terms) {
      const key = t.toLowerCase();
      if (!idx.has(key)) idx.set(key, c);
    }
    return idx;
  }

  function matchAt(tokens, i, index) {
    for (let n = 3; n >= 1; n--) {
      if (i + n > tokens.length) continue;
      const parts = tokens.slice(i, i + n);
      if (parts.some(t => t.punct)) continue;
      const c = index.get(parts.map(t => t.text).join(' '));
      if (c) return { n, concept: c };
    }
    return null;
  }

  function classify(tokens, index) {
    const ents = [];
    const wordish = (t, j) => !t.punct && !['and','with'].includes(t.text) && !DEG.has(t.text) &&
                              !STOP.has(t.text) && !/^\d/.test(t.text) && !matchAt(tokens, j, index);
    for (let i = 0; i < tokens.length;) {
      const t = tokens[i];
      if (t.punct) { ents.push({ kind: t.text === '.' ? 'boundary' : 'sep', text: t.text, attrs: {} }); i++; continue; }
      if (/^#[0-9a-f]{6}$/i.test(t.text)) {
        const hex = t.text.toUpperCase();
        ents.push({ kind: 'colour', text: hex, value: hex, attrs: {} }); i++; continue;
      }
      if (/^\d+\/\d+$/.test(t.text)) {
        const [a, b] = t.text.split('/').map(Number);
        if (b > 0) { ents.push({ kind: 'size', text: t.text, value: a / b, attrs: {} }); i++; continue; }
      }
      if (/^\d+\.\d+$/.test(t.text)) {
        ents.push({ kind: 'size', text: t.text, value: Number(t.text), attrs: {} }); i++; continue;
      }
      if (/^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/.test(t.text)) {
        ents.push({ kind: 'ratio', text: t.text, value: t.text, attrs: {} }); i++; continue;
      }
      if (t.text === 'and') { ents.push({ kind: 'conj', text: 'and', attrs: {} }); i++; continue; }
      if (t.text === 'with') { ents.push({ kind: 'with', text: 'with', attrs: {} }); i++; continue; }
      if (DEG.has(t.text)) { ents.push({ kind: 'deg', text: t.text, attrs: {} }); i++; continue; }
      const hit = matchAt(tokens, i, index);
      if (hit) {
        const c = hit.concept;
        ents.push({
          kind: c.category,
          text: tokens.slice(i, i + hit.n).map(x => x.text).join(' '),
          value: c.attributes.value ?? c.name,
          attrs: c.attributes || {},
          conceptId: c.id
        });
        i += hit.n; continue;
      }
      if (/^\d+$/.test(t.text)) { ents.push({ kind: 'quantity', text: t.text, value: +t.text, attrs: {} }); i++; continue; }
      if (STOP.has(t.text)) { ents.push({ kind: 'stop', text: t.text, attrs: {} }); i++; continue; }
      let j = i + 1;
      while (j < tokens.length && wordish(tokens[j], j)) j++;
      ents.push({ kind: 'unknown', text: tokens.slice(i, j).map(x => x.text).join(' '), attrs: {} });
      i = j;
    }
    return ents;
  }

  // ---------- Interpretation ----------
  function interpret(ents) {
    const items = [];
    const item = (group, text, status, note, colour) => {
      const it = { group, text, status, note: note || '', colour: colourHex(colour), phrase: null };
      items.push(it);
      return it;
    };

    // Format
    const format = { shape: null, ratio: null };
    const shapeE = ents.find(e => e.kind === 'shape');
    if (shapeE) { format.shape = shapeE.value; item('Format', shapeE.text, 'recognised', 'shape'); }
    else { format.shape = 'rectangle'; item('Format', 'no shape stated', 'inferred', 'defaulted to rectangle'); }
    const ratioE = ents.find(e => e.kind === 'ratio');
    if (ratioE) { format.ratio = ratioE.value; item('Format', ratioE.text, 'recognised', 'ratio'); }

    // Split into clauses on punctuation and "with" (but not "fimbriated with")
    const clauses = [];
    let cur = [];
    for (const e of ents) {
      if (['stop','shape','ratio'].includes(e.kind)) continue;
      const p = cur[cur.length - 1];
      const boundary = e.kind === 'boundary' || e.kind === 'sep' ||
        (e.kind === 'with' && !(p && p.kind === 'modifier' && p.attrs.fimbriated));
      if (boundary) { if (cur.length) clauses.push(cur); cur = []; }
      else if (e.kind !== 'with') cur.push(e);
    }
    if (cur.length) clauses.push(cur);

    const regions = [];
    const overlays = [];
    let base = null;
    let last = null; // { type: 'region' | 'overlay' | 'base', obj }

    // Region: "2 equal horizontal stripes", "1 green vertical stripe at the hoist (1/3 width)"
    function regionClause(c, dIdx) {
      const dE = c[dIdx];
      const qE = c.slice(0, dIdx).reverse().find(e => e.kind === 'quantity');
      const oE = c.find(e => e.kind === 'orientation');
      const sizeE = c.find(e => e.kind === 'size' && !e.attrs.full);
      const posE = c.find(e => e.kind === 'position' && (e.attrs.side || e.attrs.slot));
      const flip = c.some(e => e.kind === 'position' && e.attrs.relation === 'below');
      const equalE = c.find(e => e.kind === 'modifier' && e.attrs.equal) || (dE.attrs.equal ? dE : null);
      const count = qE ? qE.value : (dE.attrs.count || null);
      const cols = c.filter(e => e.kind === 'colour').map(e => ({ colour: e.value, hex: colourHex(e.value), text: e.text }));
      if (flip) cols.reverse();
      const region = {
        count, orientation: oE ? oE.value : null, equal: !!equalE,
        size: sizeE ? sizeE.value : null,
        side: posE ? (posE.attrs.side || null) : null,
        slot: posE ? (posE.attrs.slot || null) : null,
        colours: cols, alternating: c.some(e => e.kind === 'modifier' && e.attrs.alternating), weights: null
      };
      const label = [qE && qE.text, oE && oE.text, dE.text].filter(Boolean).join(' ');
      if (count) item('Field', label, 'recognised', `${count} divisions`);
      else item('Field', label, 'unknown', 'number of divisions not stated');
      if (count > 1 && !oE) item('Field', '(orientation)', 'unknown', 'not stated');
      if (count > 1) {
        if (equalE) item('Field', equalE.text, 'recognised', 'equal divisions');
        else item('Field', 'equal', 'inferred', 'divisions assumed equal');
      }
      if (sizeE) item('Field', sizeE.text, 'recognised', 'size of this region');
      if (posE) item('Field', posE.text, 'recognised', posE.attrs.side ? 'side' : 'position');
      regions.push(region);
      return { type: 'region', obj: region };
    }

    // "the middle stripe is double width"
    function applyWeight(r, c) {
      const n = r.count || 0;
      if (!n) return;
      const w = r.weights || Array.from({ length: n }, () => 1);
      const wE = c.find(e => e.kind === 'modifier' && e.attrs.weight);
      const pos = c.find(e => e.kind === 'position' && (e.attrs.anchor || e.attrs.side || e.attrs.slot));
      let idx = Math.floor(n / 2);
      if (pos) {
        if (['hoist','left','top'].includes(pos.value)) idx = 0;
        else if (['fly','right','bottom'].includes(pos.value)) idx = n - 1;
      }
      w[idx] = wE.attrs.weight;
      r.weights = w;
      item('Field', wE.text, 'recognised', `band ${idx + 1} of ${n} is ${wE.attrs.weight}x wide`);
    }

    // Colour-only or plain-field clauses: attach to the last thing described
    function attributeClause(c) {
      const colourEnts = c.filter(e => e.kind === 'colour');
      const fimIdx = c.findIndex(e => e.kind === 'modifier' && e.attrs.fimbriated);
      const posE = c.find(e => e.kind === 'position' && (e.attrs.side || e.attrs.slot || e.attrs.anchor));
      const full = c.some(e => e.kind === 'size' && e.attrs.full);
      const flip = c.some(e => e.kind === 'position' && e.attrs.relation === 'below');

      if (last && last.type === 'overlay') {
        const ov = last.obj;
        const before = colourEnts.filter(e => fimIdx < 0 || c.indexOf(e) < fimIdx);
        const after = fimIdx >= 0 ? colourEnts.filter(e => c.indexOf(e) > fimIdx) : [];
        if (!ov.colour && before.length) { ov.colour = before[0].value; ov.hex = colourHex(ov.colour); ov.inferred = false; }
        if (after.length) ov.fimbriation = { colour: after[0].value, hex: colourHex(after[0].value) };
        if (posE && !ov.anchor) ov.anchor = posE.value;
        if (full) ov.span = 'full';
        return last;
      }
      if (last && last.type === 'region') {
        const r = last.obj;
        const sizeE = c.find(e => e.kind === 'size' && !e.attrs.full);
        const sideE = c.find(e => e.kind === 'position' && (e.attrs.side || e.attrs.slot));
        if (sizeE && r.size == null) { r.size = sizeE.value; item('Field', sizeE.text, 'recognised', 'size of this region'); }
        if (sideE && !r.side && !r.slot) {
          r.side = sideE.attrs.side || null;
          r.slot = sideE.attrs.slot || null;
          item('Field', sideE.text, 'recognised', sideE.attrs.side ? 'side' : 'position');
        }
        const cols = colourEnts.map(e => ({ colour: e.value, hex: colourHex(e.value), text: e.text }));
        if (flip) cols.reverse();
        r.colours.push(...cols);
        return last;
      }
      if (colourEnts.length) {
        const first = colourEnts[0];
        const isField = c.some(e => e.kind === 'field');
        base = { colour: first.value, hex: colourHex(first.value), status: isField ? 'recognised' : 'inferred' };
        item('Field', `${first.text}${isField ? ' field' : ''}`, base.status,
             isField ? 'plain field' : 'single colour taken as the field', first.value);
        return { type: 'base', obj: base };
      }
      return last;
    }

    // Overlay layers: "pall rotated 90deg from the hoist", "a gold star and machete"
    function overlayClause(c) {
      const made = [];
      let pendingColour = null, pendingPoints = null, pendingFim = null;
      let fimMode = false, listOpen = false, lastOv = null, anchor = null, span = null, size = null, sizeText = null, rotation = null;
      const rotationRequested = c.some(e => e.kind === 'modifier' && e.attrs.rotated);
      for (let j = 0; j < c.length; j++) {
        const e = c[j];
        if (e.kind === 'modifier' && e.attrs.fimbriated) { fimMode = true; continue; }
        if (e.kind === 'modifier' && e.attrs.points) { pendingPoints = e.attrs.points; continue; }
        if (e.kind === 'colour') {
          const fim = { colour: e.value, hex: colourHex(e.value) };
          if (fimMode) {
            if (lastOv) lastOv.fimbriation = fim; else pendingFim = fim;
            fimMode = false;
          } else if (lastOv && !lastOv.colour && !listOpen) {
            lastOv.colour = e.value; lastOv.hex = colourHex(e.value);
          } else {
            pendingColour = e.value;
          }
          continue;
        }
        if (e.kind === 'conj' || e.kind === 'sep') { listOpen = true; continue; }
        if (e.kind === 'arrangement') {
          const colour = pendingColour;
          for (const p of ARRANGEMENTS[e.attrs.layout] || []) {
            const ov = { geometry:'star', name:'star', colour, hex: colourHex(colour), inferred:false,
                         anchor:null, span:null, size:p.size, rotation:null, points:p.points,
                         fimbriation: pendingFim, x:p.x, y:p.y };
            made.push(ov);
          }
          lastOv = made[made.length - 1] || lastOv;
          pendingColour = null; pendingFim = null; listOpen = false;
          continue;
        }
        if (e.kind === 'charge') {
          if (lastOv && lastOv.geometry === e.value && !listOpen) continue; // "pall (Y-shape)" is one pall
          let colour = pendingColour, inferred = false;
          if (!colour && listOpen && lastOv && lastOv.colour) { colour = lastOv.colour; inferred = true; }
          const ov = { geometry: e.attrs.composite || e.value, name: e.value, colour, hex: colourHex(colour), inferred,
                       anchor: null, span: null, size: null, rotation: null, points: pendingPoints, fimbriation: pendingFim };
          made.push(ov); lastOv = ov;
          pendingColour = null; pendingPoints = null; pendingFim = null; listOpen = false;
          continue;
        }
        if (e.kind === 'unknown') {
          if (listOpen && lastOv) {
            const cand = { geometry: null, name: e.text, colour: lastOv.colour, hex: lastOv.hex,
                           inferred: !!lastOv.colour, anchor: null, span: null, size: null, rotation: null,
                           points: null, fimbriation: null };
            made.push(cand); lastOv = cand; listOpen = false;
          } else {
            const it = item('Other', e.text, 'unknown', 'not in vocabulary');
            it.phrase = e.text;
          }
          continue;
        }
        if (e.kind === 'position' && (e.attrs.side || e.attrs.slot || e.attrs.anchor)) { anchor = e.value; continue; }
        if (e.kind === 'size' && e.attrs.full) { span = 'full'; continue; }
        if (e.kind === 'size') { size = e.value; sizeText = e.text; continue; }
        if (e.kind === 'quantity' && c[j + 1] && c[j + 1].kind === 'deg') { rotation = e.value; continue; }
      }
      if (size !== null) item('Overlay', `width ${sizeText}`, 'recognised', 'overlay width as a fraction of the flag width');
      if (rotationRequested && rotation === null) {
        item('Rotation', made.map(ov => ov.name).join(' and '), 'unknown',
             'Specify a clockwise angle, e.g. 35deg.');
      }
      for (const ov of made) {
        ov.anchor = anchor || ov.anchor || (ov.geometry ? 'centre' : null);
        if (ov.x == null) {
          const base = ov.geometry === 'union-jack' ? CANTON_POINT : (ANCHOR_POINTS[ov.anchor] || ANCHOR_POINTS.centre);
          [ov.x, ov.y] = base;
        }
        if (ov.size == null) ov.size = (ov.geometry && VOID_DEFAULT_SIZE[ov.geometry]) || 0.5;
        if (span) ov.span = span;
        if (size !== null) ov.size = size;
        if (rotation !== null) ov.rotation = rotation;
        overlays.push(ov);
      }
      return made.length ? { type: 'overlay', obj: made[made.length - 1] } : null;
    }

    for (const c of clauses) {
      const divIdx = c.findIndex(e => e.kind === 'division');
      const hasRotation = c.some((e, i) =>
        (e.kind === 'modifier' && e.attrs.rotated) ||
        (e.kind === 'quantity' && c[i + 1] && c[i + 1].kind === 'deg'));
      const hasCharge = c.some(e => e.kind === 'charge');
      if (hasRotation && !hasCharge) {
        const hasAngle = c.some((e, i) => e.kind === 'quantity' && c[i + 1] && c[i + 1].kind === 'deg');
        item('Rotation', 'rotation target', 'unknown',
             hasAngle
               ? 'Name the overlay to rotate; rotations are clockwise.'
               : 'Name the overlay and specify a clockwise angle, e.g. a star rotated 35deg.');
        continue;
      }
      const weighted = c.some(e => e.kind === 'modifier' && e.attrs.weight);
      if (weighted && last && last.type === 'region') { applyWeight(last.obj, c); continue; }
      if (divIdx >= 0) { last = regionClause(c, divIdx); continue; }
      if (c.some(e => e.kind === 'charge' || e.kind === 'arrangement')) { last = overlayClause(c) || last; continue; }
      last = attributeClause(c) || last;
    }

    // Build the base field tree
    const leafNode = r => {
      if (r.count && r.count > 1) {
        const n = r.count;
        const cols = r.colours.map(x => x.colour);
        const w = Array.from({ length: n }, (_, i) => (r.weights && r.weights[i]) || 1);
        const sum = w.reduce((a, b) => a + b, 0);
        const children = w.map((wi, i) => {
          const col = r.alternating && cols.length >= 2 ? cols[i % 2] : (cols[i] || null);
          return { size: wi / sum, sizeStatus: (r.weights || r.equal) ? 'recognised' : 'inferred',
                   node: { type: 'fill', colour: col, hex: colourHex(col) } };
        });
        return { type: 'split', orientation: r.orientation || 'horizontal', children };
      }
      const col = r.colours[0] ? r.colours[0].colour : null;
      return { type: 'fill', colour: col, hex: colourHex(col) };
    };

    const withSizes = list => {
      const stated = list.filter(x => x.size != null);
      const free = list.length - stated.length;
      const rem = Math.max(0, 1 - stated.reduce((s, x) => s + x.size, 0));
      if (free) item('Field', 'remaining share', 'inferred', 'shared equally between unsized parts');
      return list.map(x => ({
        size: x.size != null ? x.size : rem / free,
        sizeStatus: x.size != null ? 'recognised' : 'inferred',
        node: x.node
      }));
    };

    function buildField() {
      if (!regions.length) {
        return base ? { type: 'fill', colour: base.colour, hex: base.hex }
                    : { type: 'fill', colour: null, hex: null };
      }
      const sideOrder = { left: 0, right: 1 }, slotOrder = { top: 0, bottom: 1 };
      const sided = regions.filter(r => r.side).sort((a, b) => sideOrder[a.side] - sideOrder[b.side]);
      if (sided.length) {
        return { type: 'split', orientation: 'vertical',
                 children: withSizes(sided.map(r => ({ size: r.size, node: leafNode(r) }))) };
      }
      const slotted = regions.filter(r => r.slot).sort((a, b) => slotOrder[a.slot] - slotOrder[b.slot]);
      if (slotted.length) {
        return { type: 'split', orientation: 'horizontal',
                 children: withSizes(slotted.map(r => ({ size: r.size, node: leafNode(r) }))) };
      }
      if (regions.length === 1) return leafNode(regions[0]);
      return { type: 'split', orientation: 'horizontal',
               children: withSizes(regions.map(r => ({ size: r.size, node: leafNode(r) }))) };
    }
    const field = buildField();

    // Items for colours and overlays (after attributes have been attached)
    regions.forEach(r => r.colours.forEach(c => item('Colour', c.text, 'recognised', 'field colour', c.colour)));
    for (const ov of overlays) {
      const label = `${ov.colour ? ov.colour.toLowerCase() + ' ' : ''}${ov.geometry || ov.name}`;
      const status = (!ov.geometry || !ov.colour) ? 'unknown' : (ov.inferred ? 'inferred' : 'recognised');
      const details = [];
      if (ov.anchor) details.push(ov.anchor);
      if (ov.rotation !== null) details.push(`rotated ${ov.rotation}deg clockwise`);
      if (ov.fimbriation) details.push('fimbriated');
      const note = !ov.geometry ? 'not in vocabulary; looks like a charge in a list'
                 : !ov.colour ? `colour not stated${details.length ? `; ${details.join(', ')}` : ''}`
                 : ov.inferred ? `shares colour with the previous item in the list${details.length ? `; ${details.join(', ')}` : ''}`
                 : details.join(', ');
      const it = item('Overlay', label, status, note, ov.colour);
      if (!ov.geometry) it.phrase = ov.name;
    }

    const overlayOut = overlays.map(o => ({
      geometry: o.geometry, name: o.name, colour: o.colour, hex: o.hex, anchor: o.anchor,
      x: o.x, y: o.y, span: o.span, size: o.size, rotation: o.rotation, points: o.points, fimbriation: o.fimbriation,
      status: (!o.geometry || !o.colour) ? 'unknown' : (o.inferred ? 'inferred' : 'recognised')
    }));

    return {
      record: { format, field, overlays: overlayOut },
      items,
      unrecognised: items.filter(i => i.status === 'unknown')
    };
  }

  function parse(text, vocab) {
    const index = buildIndex(vocab || []);
    return interpret(classify(tokenise(text), index));
  }

  // Confirm an unrecognised phrase: attach to an existing concept, or create a new one.
  function learn(vocab, phrase, category, conceptId) {
    const p = String(phrase || '').trim().toLowerCase();
    if (!p) return null;
    if (conceptId) {
      const c = vocab.find(x => x.id === conceptId);
      if (c && !c.terms.includes(p)) c.terms.push(p);
      return c || null;
    }
    const existing = vocab.find(c => c.category === category && c.terms.includes(p));
    if (existing) return existing;
    const c = { id: 'learned_' + Math.random().toString(36).slice(2, 9), category, name: p,
                terms: [p], attributes: {}, source: 'learned' };
    vocab.push(c);
    return c;
  }

  // ---------- Geometry and scoring ----------
  // Flatten a field tree into rectangles in unit square coordinates.
  function leaves(node, x = 0, y = 0, w = 1, h = 1, out = []) {
    if (!node) return out;
    if (node.type === 'fill') { out.push({ x, y, w, h, colour: node.colour || null }); return out; }
    if (node.type === 'divided') {
      const division = Array.isArray(node.divisions) ? node.divisions[0] : null;
      if (!division) { out.push({ x, y, w, h, colour: null }); return out; }
      const colours = Array.isArray(division.colours) ? division.colours : [];
      const count = Number(division.count) || colours.length || 1;
      const rawWeights = Array.isArray(division.weights) && division.weights.length === count
        ? division.weights.map(Number)
        : [];
      const weights = rawWeights.length === count && rawWeights.every(value => Number.isFinite(value) && value > 0)
        ? rawWeights
        : Array.from({ length: count }, () => 1);
      const total = weights.reduce((sum, value) => sum + value, 0);
      const children = Array.from({ length: count }, (_, index) => {
        const colour = colours.find(item => item && item.index === index) || colours[index];
        return {
          size: weights[index] / total,
          node: { type: 'fill', colour: colour && (colour.colour || colour.hex) }
        };
      });
      return leaves({
        type: 'split',
        orientation: division.orientation === 'vertical' ? 'vertical' : 'horizontal',
        children
      }, x, y, w, h, out);
    }
    let off = 0;
    for (const ch of node.children) {
      const s = ch.size;
      if (node.orientation === 'vertical') leaves(ch.node, x + off * w, y, w * s, h, out);
      else leaves(ch.node, x, y + off * h, w, h * s, out);
      off += s;
    }
    return out;
  }

  function overlap(a, b) {
    const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
    const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
    return Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  }

  // Base layer: fraction of the target's area that has the right colour in the right place.
  function baseScore(targetField, guessField) {
    const T = leaves(targetField), G = leaves(guessField);
    let got = 0, total = 0;
    for (const t of T) {
      const area = t.w * t.h;
      total += area;
      if (!t.colour) continue;
      let same = 0;
      for (const g of G) if (g.colour) same += overlap(t, g) * colourSimilarity(g.colour, t.colour);
      got += Math.min(same, area);
    }
    return total ? got / total : 0;
  }

  const describeOv = o => `${o.colour || '?'} ${o.geometry || o.name}` +
    (o.anchor ? ` at ${o.anchor}` : '') + (o.fimbriation ? ` fimbriated ${o.fimbriation.colour}` : '');

  // Overlay layers, in order. Per layer: present 0.4, colour 0.3, fimbriation 0.15, anchor 0.15.
  function overlayScore(tOvs, gOvs) {
    if (!tOvs.length) return { score: null, details: [] };
    const used = new Set();
    let got = 0;
    const details = [];
    for (const t of tOvs) {
      // Pick the nearest unused charge of the same kind, so stars match their own neighbours
      let gi = -1, best = Infinity;
      gOvs.forEach((g, i) => {
        if (used.has(i) || g.geometry !== t.geometry) return;
        const d = (t.x != null && g.x != null) ? Math.hypot(t.x - g.x, t.y - g.y) : 0;
        if (d < best) { best = d; gi = i; }
      });
      if (gi < 0) { details.push({ ok: false, want: describeOv(t), have: 'missing', parts: ['present'] }); continue; }
      used.add(gi);
      const g = gOvs[gi];
      let pts = 0.4;
      const parts = [];
      const colourMatch = colourSimilarity(g.colour, t.colour);
      pts += 0.3 * colourMatch;
      if (colourMatch < 1) parts.push('colour');
      if (t.fimbriation) {
        const fimMatch = colourSimilarity(g.fimbriation && g.fimbriation.colour, t.fimbriation.colour);
        pts += 0.15 * fimMatch;
        if (fimMatch < 1) parts.push('fimbriation');
      } else pts += 0.15;
      if (t.x != null && g.x != null) {
        // Forgiving: full credit within 0.05 of the target, falling to nothing at 0.2
        const d = Math.hypot(t.x - g.x, t.y - g.y);
        const credit = Math.max(0, Math.min(1, (0.2 - d) / 0.15));
        pts += 0.15 * credit;
        if (credit < 1) parts.push('position');
      } else if (!t.anchor || g.anchor === t.anchor) pts += 0.15; else parts.push('anchor');
      got += pts;
      details.push({ ok: parts.length === 0, want: describeOv(t), have: describeOv(g), parts });
    }
    return { score: got / tOvs.length, details };
  }

  // Score a guess record against a target record. Base layer 60% and overlays 40% when both exist.
  function score(target, guess) {
    const hasOv = target.overlays && target.overlays.length > 0;
    const b = baseScore(target.field, guess.field);
    const o = overlayScore(target.overlays || [], guess.overlays || []);
    const wBase = hasOv ? 0.6 : 1;
    const total = wBase * b + (hasOv ? (1 - wBase) * (o.score || 0) : 0);
    return { pct: Math.round(total * 100), base: Math.round(b * 100),
             overlays: o.score == null ? null : Math.round(o.score * 100), details: o.details };
  }

  function layeredBaseScore(targetField, fieldLayers) {
    const target = leaves(targetField);
    const layers = (fieldLayers || []).map(field => leaves(field));
    const samples = 120;
    let matched = 0, total = 0;
    for (let yi = 0; yi < samples; yi++) {
      const y = (yi + 0.5) / samples;
      for (let xi = 0; xi < samples; xi++) {
        const x = (xi + 0.5) / samples;
        const targetLeaf = target.find(r => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
        if (!targetLeaf || !targetLeaf.colour) continue;
        let guessColour = null;
        for (const layer of layers) {
          const leaf = layer.find(r => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
          if (leaf && leaf.colour) guessColour = leaf.colour;
        }
        total++;
        matched += colourSimilarity(guessColour, targetLeaf.colour);
      }
    }
    return total ? matched / total : 0;
  }

  function ratioValue(ratio) {
    if (typeof ratio !== 'string') return null;
    const match = ratio.match(/^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*$/);
    if (!match) return null;
    const width = Number(match[1]), height = Number(match[2]);
    return width > 0 && height > 0 ? width / height : null;
  }

  function scoreGame(target, guess) {
    const targetOverlays = target.overlays || [];
    const guessOverlays = guess.overlays || [];
    const b = layeredBaseScore(target.field, guess.fieldLayers || []);
    const o = overlayScore(targetOverlays, guessOverlays);
    const targetFormat = target.format || {};
    const guessFormat = guess.format || {};
    const formatParts = [];
    if (targetFormat.shape) formatParts.push(targetFormat.shape === guessFormat.shape ? 1 : 0);
    const targetRatio = ratioValue(targetFormat.ratio);
    if (targetRatio !== null) {
      const guessRatio = ratioValue(guessFormat.ratio);
      formatParts.push(guessRatio !== null && Math.abs(targetRatio - guessRatio) < 0.0001 ? 1 : 0);
    }
    const format = formatParts.length
      ? formatParts.reduce((sum, value) => sum + value, 0) / formatParts.length
      : 1;
    const visual = targetOverlays.length
      ? 0.6 * b + 0.4 * (o.score || 0)
      : b;
    return {
      pct: Math.round((0.9 * visual + 0.1 * format) * 100),
      base: Math.round(b * 100),
      overlays: o.score == null ? null : Math.round(o.score * 100),
      format: Math.round(format * 100),
      details: o.details
    };
  }

  // Ready-made phrases offered as whole-line suggestions
  const SNIPPETS = [
    'standard rectangular flag', 'standard square flag',
    'two horizontal stripes', 'two vertical stripes',
    'three horizontal stripes', 'three vertical stripes',
    'equal horizontal stripes', 'equal vertical stripes',
    'alternating horizontal stripes', 'alternating vertical stripes',
    'plain red field', 'plain white background', 'plain blue field',
    'triangle from the hoist', 'pall rotated 90deg from the hoist',
    'full width', 'double width', 'fimbriated with white'
  ];
  // Named positions as points on the flag (x across, y down, both 0 to 1)
  const ANCHOR_POINTS = { centre:[0.5,0.5], hoist:[0.25,0.5], left:[0.25,0.5], fly:[0.75,0.5],
                          right:[0.75,0.5], top:[0.5,0.25], bottom:[0.5,0.75] };
  // Canton is the top-left quarter, so charges in it are placed inside that area
  const CANTON_POINT = [0.25, 0.25];

  // Named arrangements of charges. Each entry is one placed charge (x, y, size, points).
  // Positions are approximate: check them against the standard proportions before relying on them.
  const VOID_DEFAULT_SIZE = { star:0.5, disc:0.5, canton:0.5, 'union-jack':0.5 };
  const ARRANGEMENTS = {
    'southern-cross': [
      { x:0.82, y:0.62, size:0.12, points:5 },
      { x:0.62, y:0.82, size:0.12, points:5 },
      { x:0.68, y:0.42, size:0.12, points:5 },
      { x:0.90, y:0.78, size:0.12, points:5 },
      { x:0.80, y:0.30, size:0.12, points:5 }
    ]
  };

  const VERSION = 4;
  const api = { VERSION, SNIPPETS, CATEGORIES, NAMED_HEX, colourHex, seedVocabulary, tokenise, parse, learn,
                leaves, score, scoreGame };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FlagParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
