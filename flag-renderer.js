(function (root) {
  const anchors = {
    centre: [0.5, 0.5], hoist: [0.25, 0.5], left: [0.25, 0.5],
    fly: [0.75, 0.5], right: [0.75, 0.5], top: [0.5, 0.25], bottom: [0.5, 0.75]
  };
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function overlaySVG(o, W, H) {
    if (!o.geometry || !o.hex) return "";
    const anchor = anchors[o.anchor] || anchors.centre;
    const ax = o.position && Number.isFinite(o.position.x) ? o.position.x : anchor[0];
    const ay = o.position && Number.isFinite(o.position.y) ? o.position.y : anchor[1];
    const cx = ax * W, cy = ay * H, t = 0.2 * H, c = esc(o.hex);
    const fim = o.fimbriation ? ` stroke="${esc(o.fimbriation.hex || "#d9d9d9")}" stroke-width="${0.05 * H}"` : "";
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

  root.FlagRenderer = { overlaySVG };
})(typeof window !== "undefined" ? window : globalThis);
