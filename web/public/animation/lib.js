// Shared helpers for duck saver modes. All coordinates of a duck asset are kit pixels (512 canvas).
// Rule: a duck that holds a flag never flips left-right (upside down is fine).
const Duck = (() => {
  const ISO = 0.577;
  const C = { yellow: "#ffdc00", navy: "#00205b", ink: "#0d1117", paper: "#f4f1ea", graphite: "#17191d",
              orange: "#ff6700", mono: "JetBrains Mono, monospace" };

  // Chunks load on demand (build_assets.py): a mode lists them in def.needs, core.js waits for need().
  // Paths are relative to this script, so the preview and a site copy (animation/) both work.
  const BASE = ((document.currentScript && document.currentScript.src) || "").replace(/[^/]*$/, "");
  const CHUNKS = { boxes: "assets-boxes.js", bp: "assets-bp.js" };
  const loads = {};
  const has = (c) => loads[c] === true;
  function need(list) {
    return Promise.all(list.filter((c) => !has(c)).map((c) => loads[c] || (loads[c] = new Promise((ok, bad) => {
      const s = document.createElement("script");
      s.src = BASE + CHUNKS[c];
      s.onload = () => { loads[c] = true; ok(); };
      s.onerror = () => { delete loads[c]; s.remove(); bad(new Error("could not load " + CHUNKS[c])); };
      document.head.appendChild(s);
    }))));
  }

  // Compact form: ' f="#x"' means ' fill="#x" stroke="#x"'.
  const inflate = (svg) => svg.replace(/ f="(#[0-9a-fA-F]+)"/g, ' fill="$1" stroke="$1"');
  const fix = (d) => { if (d.groups) for (const g of d.groups) g.svg = inflate(g.svg); };
  Object.values(DUCKS).forEach(fix);
  // A chunk calls add({name: {fields}}): new ducks join DUCKS, fields merge into ducks already there.
  function add(more) {
    for (const [k, v] of Object.entries(more)) {
      if (v.groups) fix(v);
      DUCKS[k] = Object.assign(DUCKS[k] || {}, v);
    }
  }

  const get = (name) => {
    const d = DUCKS[name];
    if (!d) throw new Error("no duck " + name);
    return d;
  };

  const attrStr = (o) => Object.entries(o).map(([k, v]) => `${k}="${v}"`).join(" ");

  // Inner SVG of a duck. opts.shadow: "keep" | "drop" | colour. opts.only / opts.skip: arrays of group ids.
  function svg(name, opts = {}) {
    const d = get(name);
    const shadow = opts.shadow ?? "keep";
    let out = "";
    for (const g of d.groups) {
      if (opts.only && !opts.only.includes(g.id)) continue;
      if (opts.skip && opts.skip.includes(g.id)) continue;
      if (g.id === "shadow") {
        if (shadow === "drop") continue;
        if (shadow !== "keep") { out += g.svg.replace(/(fill|stroke)="#[0-9a-f]+"/g, `$1="${shadow}"`); continue; }
      }
      out += g.svg;
    }
    return `<g ${attrStr(d.attrs)}>${out}</g>`;
  }

  // Transform that puts the duck's bbox height = h. anchor "center": (cx, cy) is the bbox centre.
  // anchor "ground": cy is where the feet stand (bottom of the shadow).
  function transform(name, cx, cy, h, opts = {}) {
    const d = get(name);
    const [x0, y0, x1, y1] = d.bbox;
    const k = h / (y1 - y0);
    const mx = (x0 + x1) / 2;
    const my = opts.anchor === "ground" ? d.ground : (y0 + y1) / 2;
    const flip = opts.flip && !d.flag;
    const vflip = !!opts.vflip;
    return `translate(${cx.toFixed(1)},${cy.toFixed(1)}) scale(${(flip ? -k : k).toFixed(4)},${(vflip ? -k : k).toFixed(4)}) translate(${(-mx).toFixed(1)},${(-my).toFixed(1)})`;
  }

  function place(name, cx, cy, h, opts = {}) {
    const extra = opts.extra || "";
    return `<g transform="${transform(name, cx, cy, h, opts)}" ${extra}>${svg(name, opts)}</g>`;
  }

  // Isometric rhombus centred on (cx, cy), half-width a.
  function diamond(cx, cy, a, attrs = {}) {
    const b = a * ISO;
    return `<path d="M${cx - a} ${cy}L${cx} ${cy - b}L${cx + a} ${cy}L${cx} ${cy + b}Z" ${attrStr(attrs)}/>`;
  }

  function text(x, y, s, size, fill, opts = {}) {
    return `<text x="${x}" y="${y}" font-family="${opts.family || C.mono}" font-size="${size}" font-weight="${opts.weight || 500}" ` +
           `fill="${fill}" text-anchor="${opts.anchor || "start"}" letter-spacing="${opts.spacing || 0}" ${opts.extra || ""}>${s}</text>`;
  }

  // Font size that fits s in width w: monospace glyphs are about 0.6 em wide, plus letter spacing. At most size.
  const fit = (s, size, w, spacing = 0) => Math.min(size, Math.max(1, (w / Math.max(1, String(s).length) - spacing) / .6));

  // Deterministic random (mulberry32): the same seed gives the same sequence.
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Boxes of a filled duck in the kit's depth order: [{part, svg}]. Together they draw the whole duck.
  // Built by build_assets.py with the kit renderer, so faces split into shaded triangles stay together.
  // A box is [part, i, j, ...]: indexes of elements in the duck's groups (or {part, svg} when the groups lack one).
  function boxes(name) {
    const d = get(name);
    if (!d.boxes) return [];
    if (!d._boxes) {
      const els = d.groups.flatMap((g) => g.svg.match(/<[^>]+\/>/g) || []);
      d._boxes = d.boxes.map((b) => Array.isArray(b) ? { part: b[0], svg: b.slice(1).map((i) => els[i]).join("") }
                                                    : { part: b.part, svg: inflate(b.svg) });
    }
    return d._boxes;
  }

  const group = (kitGroup) => Object.keys(DUCK_META).filter((n) => DUCK_META[n].group === kitGroup);
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  // Progress of t inside [a, b], clamped to 0..1.
  const span = (t, a, b) => clamp((t - a) / (b - a));
  const ease = {
    inOut: (t) => (t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
    out: (t) => 1 - Math.pow(1 - t, 3),
    in: (t) => t * t * t,
    back: (t) => { const c = 1.6; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
    bounce: (t) => {
      const n = 7.5625, d = 2.75;
      if (t < 1 / d) return n * t * t;
      if (t < 2 / d) return n * (t -= 1.5 / d) * t + .75;
      if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + .9375;
      return n * (t -= 2.625 / d) * t + .984375;
    },
  };

  return { need, has, add, ISO, C, get, svg, transform, place, diamond, text, fit, rng, boxes, group, clamp, lerp, span, ease, attrStr };
})();
