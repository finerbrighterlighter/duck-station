// Classic: Flap Duck. An auto-playing side-scroller in the "tap to flap" genre, with duck-kit art:
// the kit "flying" duck threads gaps between iso cube columns over a navy-to-dusk sky.
// Gap centres come from Duck.rng (one column at a time, cached in order). The duck's height is a chain
// of gravity arcs: each column centre and each midpoint is a knot, and every arc starts with a flap
// (new upward speed) and ends exactly at the next knot, so the duck always meets each gap centre.
(() => {
  const SKY = [["0", "#000a22"], [".45", "#00205b"], [".75", "#3a2a6e"], [".92", "#a1466a"], ["1", "#ff7a3d"]];
  const COLS = [ // column faces [top, left, right, seam]
    ["#ffe14d", "#ffb400", "#ff8c00", "#d97a00"],
    ["#ffb15c", "#ff6700", "#c94f00", "#a84200"],
    ["#4a72c9", "#24479a", "#163576", "#0f2a62"],
  ];
  const NEAR_EVERY = 40;    // a near miss on every 40th column
  let st;

  // Iso prism with half-width c and height h; (x, y) is its bottom (front) vertex.
  function prism(x, y, c, h, f, seamStep) {
    const s = c * Duck.ISO, P = (a, b) => `${(x + a).toFixed(1)} ${(y + b).toFixed(1)}`;
    let out = `<path d="M${P(0, -h)}L${P(c, -h - s)}L${P(0, -h - 2 * s)}L${P(-c, -h - s)}Z" fill="${f[0]}"/>` +
              `<path d="M${P(-c, -h - s)}L${P(0, -h)}L${P(0, 0)}L${P(-c, -s)}Z" fill="${f[1]}"/>` +
              `<path d="M${P(0, -h)}L${P(c, -h - s)}L${P(c, -s)}L${P(0, 0)}Z" fill="${f[2]}"/>`;
    if (seamStep) { // cube seams: one stroked path per prism (2 cubes wide)
      let d = `M${P(-c / 2, -s / 2)}L${P(-c / 2, -h - s / 2)}M${P(c / 2, -s / 2)}L${P(c / 2, -h - s / 2)}`;
      for (let z = seamStep; z < h - 1; z += seamStep) d += `M${P(-c, -s - z)}L${P(0, -z)}L${P(c, -s - z)}`;
      out += `<path d="${d}" fill="none" stroke="${f[3]}" stroke-width="1.2"/>`;
    }
    return out;
  }

  // Duck variants for the swap every 15 s (no flags, so nothing ever needs a flip rule)
  function variants() {
    const r = Duck.rng(45);
    const v = [...Duck.group("Colour"), ...Duck.group("Props")].filter((n) => !Duck.get(n).flag && !/invert|night|navy|ink/.test(n));
    for (let i = v.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [v[i], v[j]] = [v[j], v[i]]; }
    return v;
  }

  Saver.mode("duck-flap", {
    set: "classic", title: "Flap Duck", seconds: 45,
    setup(stage, W, H) {
      const c = H * .062, cube = c * 1.155;          // column half-width; cube edge for seams
      const groundY = H * .9, D = Math.max(W * .34, H * .62), v = D / 1.25;
      const gap = H * .34, dh = H * .13;
      // far hills: iso pyramids (two shaded faces), one strip of length Lh, drawn twice
      const Lh = W * 1.6, Lc = W * 1.3, rh = Duck.rng(3), rc = Duck.rng(5);
      let hills = "";
      for (let x = -W * .1; x < Lh; x += W * (.08 + rh() * .1)) {
        const hw = H * (.12 + rh() * .14), hh = hw * (.55 + rh() * .35), y = groundY - H * .04;
        hills += `<path d="M${x - hw} ${y}L${x} ${y - hh}L${x} ${y + hw * .1}Z" fill="#2b2257"/>` +
                 `<path d="M${x} ${y - hh}L${x + hw} ${y}L${x} ${y + hw * .1}Z" fill="#1d1844"/>`;
      }
      hills += `<rect x="${-W * .2}" y="${groundY - H * .04}" width="${Lh + W * .4}" height="${H * .2}" fill="#1d1844"/>`;
      // mid clouds: small clusters of pale cubes
      let clouds = "";
      const cf = ["#8d84c4", "#6a5fa8", "#544a8f"];
      for (let x = W * .1; x < Lc; x += W * (.22 + rc() * .2)) {
        const y = H * (.12 + rc() * .45), e = H * (.016 + rc() * .01), n = 3 + Math.floor(rc() * 4);
        const ce = e * .866;
        for (let k = 0; k < n; k++) clouds += prism(x + (k - n / 2) * ce * 2, y + (k % 2) * e * .5 * 0, ce, e, cf);
        if (n > 4) clouds += prism(x - ce, y - e, ce, e, cf) + prism(x + ce, y - e, ce, e, cf);
      }
      // ground: a row of dark cubes, one period = one cube pitch
      const ge = H * .035, gc = ge * .866;
      let ground = "";
      for (let x = -gc * 2; x < W + gc * 4; x += gc * 2) ground += prism(x, groundY + ge, gc, ge, ["#2a3a7a", "#1a2858", "#121e46"]);
      ground += `<rect x="${-W}" y="${groundY + ge - 1}" width="${W * 3}" height="${H - groundY}" fill="#0b1433"/>`;
      const K = Math.ceil(W / D) + 2;
      let pool = "";
      for (let j = 0; j < K; j++) pool += `<g></g>`;
      const grad = `<linearGradient id="fpsky" x1="0" y1="0" x2="0" y2="1">${SKY.map(([o, col]) => `<stop offset="${o}" stop-color="${col}"/>`).join("")}</linearGradient>`;
      const fs = Math.max(16, H * .026);
      stage.innerHTML = `<defs>${grad}</defs><rect width="${W}" height="${H}" fill="url(#fpsky)"/>` +
        `<g id="fph">${hills}<g transform="translate(${Lh},0)">${hills}</g></g>` +
        `<g id="fpc">${clouds}<g transform="translate(${Lc},0)">${clouds}</g></g>` +
        `<g id="fpp">${pool}</g><g id="fpg">${ground}</g>` +
        `<g id="fpd"><g></g></g>` +
        Duck.text(0, 0, "PHEW!", fs * 1.3, "#ffdc00", { weight: 700, spacing: 3, extra: 'id="fpw" display="none"' }) +
        Duck.text(W * .035, H * .06 + fs, "QUACKS 0", fs, "#f4f1ea", { weight: 700, spacing: 4, extra: 'id="fpn"' });
      const $ = (id) => stage.querySelector(id);
      st = { W, H, c, cube, groundY, D, v, gap, dh, Lh, Lc, gc, gaps: [],
        hills: $("#fph"), clouds: $("#fpc"), poolG: $("#fpp"), slots: [...$("#fpp").children].map((g) => ({ g, i: null })),
        groundG: $("#fpg"), duckG: $("#fpd"), phew: $("#fpw"), count: $("#fpn"),
        list: variants(), dname: null, last: {}, X0: W * .95, dx: W * .3 };
    },
    draw(t) {
      const { W, H, D, v, gap, dh, c, groundY } = st;
      const set = (el, k, val) => { if (st.last[k] !== val) { el.setAttribute(k.split(":")[0], val); st.last[k] = val; } };
      // gap centre of column i, made in order so any t gives the same list
      const lo = H * .27, hi = groundY - H * .27;
      const G = (i) => {
        if (i < 0) return (lo + hi) / 2;
        while (st.gaps.length <= i) {
          const n = st.gaps.length, r = Duck.rng(n * 7919 + 17)();
          const prev = n ? st.gaps[n - 1] : (lo + hi) / 2;
          st.gaps.push(Duck.clamp(prev + (r - .5) * H * .45, lo, hi));
        }
        return st.gaps[i];
      };
      const near = (i) => i > 0 && i % NEAR_EVERY === 17;

      const S = t * v;                                   // world scroll (px)
      const wx = S + st.dx;                              // duck's world x
      // --- duck path: knots at column centres and midpoints, one flap per arc ---
      const u = (wx - st.X0) / D, i = Math.floor(u), s = u - i;
      const half = s < .5 ? 0 : 1;
      const y0 = half ? (G(i) + G(i + 1)) / 2 : G(i), y1 = half ? G(i + 1) : (G(i) + G(i + 1)) / 2;
      const Ts = D / v / 2, tau = (s - half * .5) * D / v, grav = H * 1.45;
      const b = (y1 - y0) / Ts - .5 * grav * Ts;         // speed right after the flap
      const y = y0 + b * tau + .5 * grav * tau * tau, vy = b + grav * tau;
      // --- columns: pool slot shows column base + j; rebuild a slot only when its column changes ---
      const base = Math.floor((S - st.X0) / D);
      st.slots.forEach((sl, j) => {
        const ci = base + j;
        if (sl.i === ci) return;
        sl.i = ci;
        if (ci < 0) { sl.g.innerHTML = ""; return; }
        const gy = G(ci) + (near(ci) ? -(gap / 2 - dh * .42) : 0);   // near miss: the floor stack rises to the duck
        const f = COLS[ci % COLS.length], s2 = c * Duck.ISO;
        const top = gy - gap / 2 + s2, bot = gy + gap / 2 + s2;     // visual edges at the face centres
        const x = st.X0 + ci * D;
        const hTop = top + s2 + H * .1;                              // hanging stack reaches above the screen
        sl.g.innerHTML = prism(x, top, c, hTop, f, st.cube) + prism(x, groundY, c, groundY - bot, f, st.cube);
      });
      set(st.poolG, "transform", `translate(${(-S).toFixed(1)},0)`);
      set(st.hills, "transform:h", `translate(${(-(S * .12) % st.Lh).toFixed(1)},0)`);
      set(st.clouds, "transform:c", `translate(${(-(S * .35) % st.Lc).toFixed(1)},0)`);
      set(st.groundG, "transform:g", `translate(${(-S % (2 * st.gc)).toFixed(1)},0)`);
      // --- counter: columns whose centre the duck has passed ---
      const passed = Math.max(0, i + 1);
      if (st.last.n !== passed) { st.count.textContent = `QUACKS ${passed}`; st.last.n = passed; }
      // --- duck: always the kit "flying" duck (no variants here); tilt follows the climb ---
      const name = "flying";
      if (name !== st.dname) {
        const d = Duck.get(name);
        st.duckG.firstChild.innerHTML = name === "flying"
          ? `<g ${Duck.attrStr(d.attrs)}>${d.groups.filter((g) => g.id !== "shadow").map((g) => g.id === "wings-2" ? `<g class="w">${g.svg}</g>` : g.svg).join("")}</g>`
          : Duck.svg(name, { shadow: "drop" });
        st.wing = st.duckG.querySelector(".w");
        st.dname = name; st.last.w = null; st.last.d = null;
      }
      const since = tau;                                 // time since the last flap
      let rot = Duck.clamp(vy / v * 32, -28, 40);
      // near miss: a wobble after the column centre, plus a "PHEW"
      const nearI = near(i) && half === 0 && tau < .9;
      if (nearI) rot += Math.sin(tau * 26) * 22 * Math.exp(-tau * 3.2);
      const sq = 1 + .1 * Math.exp(-since * 14) * (b < 0 ? 1 : 0);   // short stretch on a real flap
      const tr = `translate(${st.dx.toFixed(1)},${y.toFixed(1)}) rotate(${rot.toFixed(1)}) scale(${(1 / sq).toFixed(3)},${sq.toFixed(3)}) ` +
                 Duck.transform(name, 0, 0, dh);
      set(st.duckG.firstChild, "transform:d", tr);
      if (st.wing) {
        const p = Duck.span(since, 0, .28), lift = b < 0 ? -Math.sin(Math.PI * p) * 55 : Math.sin(since * 9) * 8;
        set(st.wing, "transform:w", `translate(0,${lift.toFixed(1)})`);
      }
      if (nearI && tau > .05) {
        set(st.phew, "x", (st.dx + dh * .7).toFixed(1));
        set(st.phew, "y", (y - dh * .8 - tau * H * .05).toFixed(1));
      }
      set(st.phew, "display", nearI && tau > .05 && tau < .85 ? "inline" : "none");
    },
  });
})();
