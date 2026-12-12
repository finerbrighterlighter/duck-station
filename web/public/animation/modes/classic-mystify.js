// Classic: Mystify Your Duck (homage to the motion of "Mystify Your Mind").
// Two closed 4-point polylines bounce around the screen. Each vertex moves on its own closed-form
// triangle wave, so any frame is a pure function of t. Each shape keeps 6 trailing copies (earlier
// positions); their fade is baked into the stroke colour. A tiny kit duck rides each newest vertex.
(() => {
  const TRAILS = 6, LAG = .11;   // copies and seconds between copies
  const CYCLE = ["#ffdc00", "#ff6700", "#5fd3a5", "#ff7fbf", "#4aa3ff", "#b48cff"];
  const VARS = ["duck", "station", "mint", "pink", "white", "purple"];   // duck variant per cycle colour
  const BG = [0, 0, 0];
  let st;

  const hex = (c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  // Colour on the duck cycle at phase p (1 unit = one colour step), mixed toward the background by f.
  function colour(p, f) {
    const n = CYCLE.length, i = Math.floor(p) % n, j = (i + 1) % n, u = Duck.ease.inOut(p - Math.floor(p));
    const a = rgb(CYCLE[(i + n) % n]), b = rgb(CYCLE[j]);
    return hex(a.map((v, k) => Duck.lerp(Duck.lerp(v, b[k], u), BG[k], f)));
  }
  // Triangle wave between lo and hi, start s0, speed v (px/s): bounces at the edges.
  function tri(s0, v, lo, hi, t) {
    const L = hi - lo, s = ((s0 - lo + v * t) % (2 * L) + 2 * L) % (2 * L);
    return s < L ? [lo + s, Math.sign(v)] : [hi - (s - L), -Math.sign(v)];
  }

  Saver.mode("duck-mystify", {
    set: "classic", title: "Mystify Your Duck", seconds: 40,
    setup(stage, W, H) {
      const r = Duck.rng(2024), sp = H / 1080;
      const shapes = [0, 1].map((k) => ({
        verts: [0, 1, 2, 3].map(() => ({
          x0: r() * W, y0: r() * H,
          vx: (r() < .5 ? -1 : 1) * (150 + r() * 170) * sp, vy: (r() < .5 ? -1 : 1) * (130 + r() * 150) * sp,
        })),
        phase: k * 3, rate: .09 + k * .02,
      }));
      const dh = Math.round(H * .05);
      const defs = VARS.map((v) => `<g id="my-${v}-r">${Duck.place(v, 0, 0, 100, { shadow: "drop" })}</g>` +
                   `<g id="my-${v}-l">${Duck.place(v, 0, 0, 100, { shadow: "drop", flip: true })}</g>`).join("");
      let body = "";
      shapes.forEach((s, k) => {
        // oldest copy first so the newest line is on top
        for (let c = TRAILS; c >= 0; c--) body += `<polygon data-s="${k}" data-c="${c}" fill="none" stroke-width="${(c ? 2 : 3) * Math.max(1, sp)}" stroke-linejoin="round"/>`;
      });
      for (let i = 0; i < 8; i++) body += `<use href="#my-duck-r"/>`;
      stage.innerHTML = `<defs>${defs}</defs><rect width="${W}" height="${H}" fill="#000"/><g id="my">${body}</g>`;
      const polys = [...stage.querySelectorAll("#my polygon")].map((el) => ({ el, s: +el.dataset.s, c: +el.dataset.c, pts: "", col: "" }));
      const ducks = [...stage.querySelectorAll("#my use")].map((el) => ({ el, href: "", tr: "" }));
      st = { W, H, shapes, polys, ducks, m: dh * .7, dh };
    },
    draw(t) {
      const { W, H, m, shapes } = st;
      const pos = (s, tt) => s.verts.map((v) => {
        const [x, dx] = tri(v.x0, v.vx, m, W - m, tt), [y] = tri(v.y0, v.vy, m, H - m, tt);
        return [x, y, dx];
      });
      for (const p of st.polys) {
        const s = shapes[p.s], tt = t - p.c * LAG;   // tri() is fine with negative time
        const pts = pos(s, tt).map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
        if (pts !== p.pts) { p.el.setAttribute("points", pts); p.pts = pts; }
        const col = colour(s.phase + t * s.rate, p.c / (TRAILS + 1.5));
        if (col !== p.col) { p.el.setAttribute("stroke", col); p.col = col; }
      }
      shapes.forEach((s, k) => pos(s, t).forEach(([x, y, dx], i) => {
        const d = st.ducks[k * 4 + i];
        const v = VARS[Math.floor(s.phase + t * s.rate + .5) % VARS.length];   // nearest cycle colour
        const href = `#my-${v}-${dx < 0 ? "l" : "r"}`;
        if (href !== d.href) { d.el.setAttribute("href", href); d.href = href; }
        const tr = `translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${(st.dh / 100).toFixed(3)})`;
        if (tr !== d.tr) { d.el.setAttribute("transform", tr); d.tr = tr; }
      }));
    },
  });
})();
