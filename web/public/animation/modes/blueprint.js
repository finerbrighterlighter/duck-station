// 3. Blueprint: a kit line drawing draws itself on blueprint paper, balloons call out the parts,
// the title block types itself, then a scan line wipes the sheet and the next variant starts.
(() => {
  const PER = 10; // seconds per drawing
  const BG = "#123a7a", MINOR = "#1c4689", MAJOR = "#2a59a5", LINE = "#eef3ff", DIM = "#a9c0f0";
  const BASE = ["head", "beak", "body", "tail", "foot_l", "foot_r"];
  let st;

  function pickList() {
    const r = Duck.rng(23);
    const names = Object.keys(DUCKS).filter((n) => n.startsWith("bp:") && n !== "bp:duck");
    for (let i = names.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [names[i], names[j]] = [names[j], names[i]]; }
    return ["bp:duck", ...names];
  }

  const fit = Duck.fit;

  const label = (id) => id.replace(/_l$/, " L").replace(/_r$/, " R").replace(/[_-]/g, " ").toUpperCase();

  // Spread values so neighbours are at least `gap` apart, keeping them inside [lo, hi].
  function spread(ys, gap, lo, hi) {
    const o = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
    for (let k = 1; k < o.length; k++) o[k].y = Math.max(o[k].y, o[k - 1].y + gap);
    if (o.length && o[o.length - 1].y > hi) {
      o[o.length - 1].y = hi;
      for (let k = o.length - 2; k >= 0; k--) o[k].y = Math.min(o[k].y, o[k + 1].y - gap);
    }
    const out = [];
    o.forEach((e) => { out[e.i] = Math.max(lo, e.y); });
    return out;
  }

  function build(n) {
    const { H, fs, x0, tb } = st;
    const name = st.list[n % st.list.length];
    const d = Duck.get(name);
    const h = H * .7, cx = (x0 + tb.x) * .5 - H * .01, cy = H * .5;
    const [bx0, by0, bx1, by1] = d.bbox;
    const k = h / (by1 - by0), mx = (bx0 + bx1) / 2, my = (by0 + by1) / 2;
    const P = (x, y) => [cx + (x - mx) * k, cy + (y - my) * k];
    const body = d.groups.map((gr) => `<g${gr.id === "shadow" ? ` stroke="${DIM}"` : ""}>${gr.svg}</g>`).join("");
    // dimension lines: height on the left, width below
    const [L, T] = P(bx0, by0), [R, B] = P(bx1, by1);
    const dx = L - H * .17, dy = B + H * .045, a = H * .009;
    const arrowV = (x, y, s) => `<path d="M${x} ${y}l${-a * .6} ${s * a * 1.8}h${a * 1.2}Z" fill="${LINE}"/>`;
    const arrowH = (x, y, s) => `<path d="M${x} ${y}l${s * a * 1.8} ${-a * .6}v${a * 1.2}Z" fill="${LINE}"/>`;
    const tx = dx - H * .014, ty = (T + B) / 2;
    const dim = `<g class="dim" stroke="${DIM}" stroke-width="1" fill="none">` +
      `<path d="M${L - H * .01} ${T}H${dx - H * .012}M${L - H * .01} ${B}H${dx - H * .012}M${L} ${B + H * .012}V${dy + H * .012}M${R} ${B + H * .012}V${dy + H * .012}"/>` +
      `<path stroke="${LINE}" d="M${dx} ${T}V${B}M${L} ${dy}H${R}"/></g>` +
      `<g class="dim">${arrowV(dx, T, 1)}${arrowV(dx, B, -1)}${arrowH(L, dy, 1)}${arrowH(R, dy, -1)}` +
      Duck.text(tx, ty, Math.round(by1 - by0), fs, LINE, { anchor: "middle", weight: 700, extra: `transform="rotate(-90 ${tx} ${ty})"` }) +
      Duck.text((L + R) / 2, dy - H * .01, Math.round(bx1 - bx0), fs, LINE, { anchor: "middle", weight: 700 }) + `</g>`;
    st.d.innerHTML = `<g transform="${Duck.transform(name, cx, cy, h)}"><g fill="none" stroke="${LINE}" stroke-linejoin="round" stroke-linecap="round">${body}</g></g>` + dim;
    st.paths = [...st.d.firstChild.querySelectorAll("path")].map((p) => {
      const hidden = p.hasAttribute("stroke-dasharray");
      if (hidden) p.setAttribute("opacity", "0");
      else { p.setAttribute("pathLength", "1"); p.setAttribute("stroke-dasharray", "1 1"); p.setAttribute("stroke-dashoffset", "1"); }
      return { p, hidden };
    });
    const solid = st.paths.filter((q) => !q.hidden);
    solid.forEach((q, i) => { q.a = .2 + i * (3.2 / Math.max(1, solid.length)); });
    st.dims = [...st.d.querySelectorAll(".dim")];

    // balloons: extra parts first (props, flags), then the base parts
    const extras = d.groups.map((gr) => gr.id).filter((id) => id !== "shadow" && !BASE.includes(id) && !/^eye/.test(id));
    const ids = [...extras.slice(0, 3), ...BASE].filter((id) => d.groups.find((gr) => gr.id === id)).slice(0, 6);
    const r = H * .021, gap = r * 2.8;
    const items = ids.map((id) => {
      const b = d.groups.find((gr) => gr.id === id).bbox;
      const [px, py] = P((b[0] + b[2]) / 2, (b[1] + b[3]) / 2);
      return { id, tx: px, ty: py, side: px < cx ? -1 : 1 };
    });
    for (const side of [-1, 1]) {
      const grp = items.filter((it) => it.side === side);
      const ys = spread(grp.map((it) => it.ty), gap, T + r, B - r);
      grp.forEach((it, i) => { it.by = ys[i]; it.bx = side < 0 ? L - H * .08 : R + H * .07; });
    }
    // parts list in the right column
    const lx = tb.x, ly = st.y0 + H * .1, lw = tb.w, lh = fs * 2.1;
    let list = `<g class="lst">` + Duck.text(lx, ly - lh * .4, "PARTS LIST", fs, LINE, { spacing: 3, weight: 700 }) +
      `<line x1="${lx}" x2="${lx + lw}" y1="${ly}" y2="${ly}" stroke="${LINE}" stroke-width="1.2"/></g>`;
    items.forEach((it, i) => {
      const y = ly + (i + 1) * lh;
      list += `<g class="lst">` + Duck.text(lx + fs * .3, y - lh * .3, String(i + 1).padStart(2, "0"), fs, LINE, { weight: 700 }) +
        Duck.text(lx + fs * 3, y - lh * .3, label(it.id), fit(label(it.id), fs, lw - fs * 8, 2), LINE, { spacing: 2 }) +
        Duck.text(lx + lw - fs * .3, y - lh * .3, "QTY 1", fs * .85, DIM, { anchor: "end", spacing: 1 }) +
        `<line x1="${lx}" x2="${lx + lw}" y1="${y}" y2="${y}" stroke="${MAJOR}" stroke-width="1"/></g>`;
    });
    st.pl.innerHTML = items.map((it, i) => {
      const ex = it.bx - it.side * r;
      return `<g class="bal"><path d="M${ex} ${it.by}L${it.tx} ${it.ty}" pathLength="1" stroke-dasharray="1 1" stroke="${LINE}" stroke-width="1.4" fill="none"/>` +
        `<circle cx="${it.tx}" cy="${it.ty}" r="${H * .004}" fill="${LINE}"/>` +
        `<g class="bc" data-x="${it.bx}" data-y="${it.by}"><circle cx="${it.bx}" cy="${it.by}" r="${r}" fill="${BG}" stroke="${LINE}" stroke-width="2"/>` +
        Duck.text(it.bx, it.by + r * .36, i + 1, r, LINE, { anchor: "middle", weight: 700 }) + `</g></g>`;
    }).join("") + list;
    st.bals = [...st.pl.querySelectorAll(".bal")].map((g) => ({ lead: g.children[0], dot: g.children[1], c: g.children[2] }));
    st.lst = [...st.pl.querySelectorAll(".lst")];
    const i = n % st.list.length;
    st.texts = [`DUCK-${String(i + 1).padStart(3, "0")}`, name.slice(3).toUpperCase(), "1:1", `${i + 1} OF ${st.list.length}`];
    st.tv.forEach((e, j) => e.setAttribute("font-size", fit(st.texts[j] + "_", st.fs * 1.15, st.tvw, 2)));
    st.built = n;
  }

  Saver.mode("blueprint", {
    title: "Blueprint", needs: ["bp"], seconds: 40, portrait: "fit",
    setup(stage, W, H) {
      const g = H / 45, m = Math.round(H * .035), fs = Math.max(12, H * .016);
      const x0 = m + 8, y0 = m + 8, x1 = W - m - 8, y1 = H - m - 8;
      // title block: bottom right
      const tw = Math.min(W * .28, H * .56), th = H * .19, pad = H * .025;
      const tb = { x: x1 - tw - pad, y: y1 - th - pad, w: tw, h: th };
      const rows = 4, rh = th / rows, c1 = tb.x + tw * .3;
      let tbl = `<rect x="${tb.x}" y="${tb.y}" width="${tw}" height="${th}" fill="${BG}" stroke="${LINE}" stroke-width="2"/>`;
      for (let i = 1; i < rows; i++) tbl += `<line x1="${tb.x}" x2="${tb.x + tw}" y1="${tb.y + i * rh}" y2="${tb.y + i * rh}" stroke="${LINE}" stroke-width="1"/>`;
      tbl += `<line x1="${c1}" x2="${c1}" y1="${tb.y}" y2="${tb.y + th}" stroke="${LINE}" stroke-width="1"/>`;
      const keys = ["DWG NO", "TITLE", "SCALE", "SHEET"];
      keys.forEach((k, i) => { tbl += Duck.text(tb.x + tw * .04, tb.y + i * rh + rh * .62, k, fs * .85, DIM, { spacing: 2 }); });
      const vals = keys.map((k, i) => Duck.text(c1 + tw * .05, tb.y + i * rh + rh * .66, "", fs * 1.15, LINE,
        { spacing: 2, weight: 700, extra: `class="tv"` })).join("");
      const NOTES = ["NOTES", "1. DIMENSIONS IN KIT PX, 512 CANVAS.", "2. ISO SLOPE 0.577.", "3. HIDDEN EDGES DASHED.", "4. DO NOT SCALE THE DUCK."];
      const nfs = fit(NOTES[1], fs * .85, x1 - tb.x - fs, 2);
      const notes = NOTES
        .map((s, i) => Duck.text(tb.x, tb.y - H * .03 - (4 - i) * fs * 1.7, s, i ? nfs : fs, i ? DIM : LINE,
          { spacing: 2, weight: i ? 500 : 700 })).join("");
      stage.innerHTML = `<defs>` +
        `<pattern id="bpg" x="${x0}" y="${y0}" width="${g}" height="${g}" patternUnits="userSpaceOnUse"><path d="M${g} 0V${g}H0" fill="none" stroke="${MINOR}" stroke-width="1"/></pattern>` +
        `<pattern id="bpG" x="${x0}" y="${y0}" width="${g * 5}" height="${g * 5}" patternUnits="userSpaceOnUse"><path d="M${g * 5} 0V${g * 5}H0" fill="none" stroke="${MAJOR}" stroke-width="1.2"/></pattern>` +
        `<clipPath id="bpc"><rect id="bpcr" x="0" y="0" width="${W}" height="${H}"/></clipPath>` +
        `<filter id="bpglow" x="-200%" y="-5%" width="500%" height="110%"><feGaussianBlur stdDeviation="${H * .005}"/></filter></defs>` +
        `<rect width="${W}" height="${H}" fill="${BG}"/>` +
        `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="url(#bpg)"/>` +
        `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="url(#bpG)"/>` +
        `<rect x="${m}" y="${m}" width="${W - 2 * m}" height="${H - 2 * m}" fill="none" stroke="${LINE}" stroke-width="3"/>` +
        `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="none" stroke="${LINE}" stroke-width="1.2"/>` +
        Duck.text(x0 + H * .02, y0 + H * .04, "DUCK STATION · DRAWING OFFICE", fs, DIM, { spacing: 3 }) +
        notes + tbl +
        `<g clip-path="url(#bpc)"><g id="bpd"></g><g id="bpl"></g><g>${vals}</g></g>` +
        `<g id="bpw" opacity="0"><rect x="-4" y="${y0}" width="8" height="${y1 - y0}" fill="${LINE}" filter="url(#bpglow)"/>` +
        `<rect x="-1" y="${y0}" width="2" height="${y1 - y0}" fill="${LINE}"/></g>`;
      st = { W, H, fs, tvw: tb.x + tw * .95 - (c1 + tw * .05), x0, y0, x1, y1, tb, list: pickList(), built: -1,
        d: stage.querySelector("#bpd"), pl: stage.querySelector("#bpl"), tv: [...stage.querySelectorAll(".tv")],
        clip: stage.querySelector("#bpcr"), wipe: stage.querySelector("#bpw") };
    },

    draw(t) {
      const n = Math.floor(t / PER), u = t % PER;
      if (st.built !== n) build(n);
      for (const q of st.paths) {
        if (q.hidden) q.p.setAttribute("opacity", Duck.span(u, 3.4, 4.2).toFixed(2));
        else q.p.setAttribute("stroke-dashoffset", (1 - Duck.ease.inOut(Duck.span(u, q.a, q.a + 1.0))).toFixed(3));
      }
      const dimA = Duck.span(u, 4.0, 4.6).toFixed(2);
      st.dims.forEach((g) => g.setAttribute("opacity", dimA));
      st.bals.forEach((b, i) => {
        const a = 4.6 + i * .28;
        const s = Duck.ease.back(Duck.span(u, a, a + .35));
        const x = +b.c.dataset.x, y = +b.c.dataset.y;
        b.c.setAttribute("transform", `translate(${x},${y}) scale(${s.toFixed(3)}) translate(${-x},${-y})`);
        b.lead.setAttribute("stroke-dashoffset", (1 - Duck.span(u, a + .15, a + .5)).toFixed(3));
        b.dot.setAttribute("opacity", Duck.span(u, a + .45, a + .5).toFixed(2));
      });
      st.lst.forEach((g, i) => g.setAttribute("opacity", Duck.span(u, 4.4 + i * .28, 4.7 + i * .28).toFixed(2)));
      // the title block types its values one after another
      let c = 5.8;
      st.texts.forEach((s, i) => {
        const k = Math.floor(Duck.clamp((u - c) * 18, 0, s.length));
        st.tv[i].textContent = s.slice(0, k) + (k < s.length && u > c ? "_" : "");
        c += s.length / 18 + .15;
      });
      // wipe: a scan line sweeps left to right and clears the sheet
      const w = Duck.ease.inOut(Duck.span(u, 8.8, 9.8));
      const wx = st.x0 + (st.x1 - st.x0) * w;
      st.clip.setAttribute("x", w > 0 ? wx.toFixed(1) : 0);
      st.wipe.setAttribute("transform", `translate(${wx.toFixed(1)},0)`);
      st.wipe.setAttribute("opacity", w > 0 && w < 1 ? 1 : 0);
    },
  });
})();
