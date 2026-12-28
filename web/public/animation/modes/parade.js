// 2. Parade: an endless line of kit variants hops along iso stepping stones, top-left to bottom-right.
// Each duck hops one stone per HOP seconds; a new duck joins every GAP seconds. Caption names the duck
// nearest the screen centre. Two themes: "parade" (paper) and "parade-night" (graphite, with a soft light
// that walks with each duck so dark variants such as ink, navy and night stay readable).
(() => {
  const GAP = 2.5, HOP = 0.5;
  const THEMES = {
    day: { bg: Duck.C.paper, dot: "#e3ddcf", tops: ["#dcd5c4", "#d6cebc", "#e1dacb"], left: "#b4ab97", right: "#9c927d",
           cap: "#8a8373", glow: 0 },
    night: { bg: "#17191d", dot: "#24282f", tops: ["#3d434d", "#383e47", "#424852"], left: "#2b3038", right: "#22262c",
             cap: "#7d828c", glow: .16 },
  };
  let st;

  function pickList() {
    const order = ["Master", "Colour", "Expressions", "Props", "Work", "Places", "Seasons", "Poses"];
    const r = Duck.rng(23);
    const names = order.flatMap((g) => Duck.group(g)).filter((n) => DUCK_META[n].filled &&
      !/^(exploded|parts-sheet)$/.test(n) && Duck.get(n).groups.some((g) => g.id === "shadow"));
    for (let i = names.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [names[i], names[j]] = [names[j], names[i]]; }
    return names;
  }

  // Size and foot point of a variant: scale so the shadow (the footprint) has the same width for all.
  function fit(name, foot) {
    const d = Duck.get(name);
    const sb = d.groups.find((g) => g.id === "shadow").bbox;
    const [x0, y0, x1, y1] = d.bbox;
    let k = foot / (sb[2] - sb[0]);
    k = Math.min(k, (foot * 4.6) / (y1 - y0)); // keep wide group drawings (family) in check
    return { k, h: k * (y1 - y0), dx: ((x0 + x1) / 2 - (sb[0] + sb[2]) / 2) * k };
  }

  function slab(cx, cy, a, th, top, left, right) {
    const b = a * Duck.ISO;
    return `<path d="M${cx - a} ${cy}L${cx} ${cy + b}L${cx} ${cy + b + th}L${cx - a} ${cy + th}Z" fill="${left}"/>` +
      `<path d="M${cx + a} ${cy}L${cx} ${cy + b}L${cx} ${cy + b + th}L${cx + a} ${cy + th}Z" fill="${right}"/>` +
      Duck.diamond(cx, cy, a, { fill: top });
  }

  const mode = (theme) => ({
    title: theme === "night" ? "Parade, night" : "Parade", seconds: 40, portrait: "fit",
    setup(stage, W, H) {
      const T = THEMES[theme];
      const step = H * 0.075;                 // x distance between stone centres
      const a = step * 0.47, th = a * 0.3;    // stone half-width and slab thickness
      const foot = step * 0.6;                // shadow width of each duck
      // stone k centre: (W/2, H/2) + (k - kc) * (step, step * ISO); kc = stone at the screen centre
      const kc = Math.ceil(W / 2 / step) + 3;
      const N = kc * 2 + 1;
      const r = Duck.rng(7);
      let stones = "";
      for (let k = 0; k < N; k++) {
        const x = W / 2 + (k - kc) * step, y = H / 2 + (k - kc) * step * Duck.ISO;
        const j = (r() - .5) * a * .08, s = .92 + r() * .16;
        const tone = T.tops[Math.floor(r() * 3)];
        stones += slab(x + j, y, a * s, th, tone, T.left, T.right);
      }
      // faint iso dot grid on the paper
      const gx = step, gy = step * Duck.ISO;
      const dots = `<pattern id="pdots" width="${gx}" height="${gy * 2}" patternUnits="userSpaceOnUse">` +
        `<circle cx="1.5" cy="1.5" r="1.4" fill="${T.dot}"/><circle cx="${gx / 2 + 1.5}" cy="${gy + 1.5}" r="1.4" fill="${T.dot}"/></pattern>` +
        `<radialGradient id="pglow"><stop offset="0" stop-color="#fff" stop-opacity="${T.glow}"/>` +
        `<stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>`;
      const fs = Math.max(14, H * .018);
      stage.innerHTML = `<defs>${dots}</defs><rect width="${W}" height="${H}" fill="${T.bg}"/>` +
        `<rect width="${W}" height="${H}" fill="url(#pdots)"/>` +
        `<g id="pw"><g id="pst">${stones}</g><g id="pd"></g></g>` +
        Duck.text(W * .05, H * .92, "", fs, T.cap, { spacing: 4, extra: 'id="pcap"' });
      st = { glow: T.glow, W, H, step, kc, N, foot, list: pickList(), fits: {}, nodes: new Map(), wrap: stage.querySelector("#pw"),
             layer: stage.querySelector("#pd"), cap: stage.querySelector("#pcap"), capName: "", key: "" };
    },
    draw(t) {
      const { W, H, step, kc, N, list } = st;
      // slow sideways drift of the whole path (burn-in guard)
      const drift = Math.sin(t * 2 * Math.PI / 40) * H * .03;
      st.wrap.setAttribute("transform", `translate(${(-drift * Duck.ISO).toFixed(1)},${drift.toFixed(1)})`);
      // duck i joined at time i * GAP at stone 0; its position in stones = (t - i * GAP) / HOP
      const iMax = Math.floor(t / GAP), iMin = Math.ceil((t - (N - 1) * HOP) / GAP);
      const want = [];
      for (let i = iMax; i >= iMin; i--) want.push(i); // newest (top-left, behind) first
      const key = want.join(",");
      if (key !== st.key) {
        const keep = new Map();
        st.layer.textContent = "";
        for (const i of want) {
          let n = st.nodes.get(i);
          if (!n) {
            const name = list[((i % list.length) + list.length) % list.length];
            const f = st.fits[name] || (st.fits[name] = fit(name, st.foot));
            const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
            const halo = st.glow ? `<ellipse cx="${f.dx.toFixed(1)}" cy="${(-f.h * .45).toFixed(1)}" rx="${(f.h * .62).toFixed(1)}" ry="${(f.h * .62).toFixed(1)}" fill="url(#pglow)"/>` : "";
            g.innerHTML = halo + `<g>${Duck.place(name, f.dx, 0, f.h, { anchor: "ground", only: ["shadow"] })}</g>` +
              `<g>${Duck.place(name, f.dx, 0, f.h, { anchor: "ground", skip: ["shadow"] })}</g>`;
            n = { g, name, sh: g.children[g.children.length - 2], body: g.lastChild, h: f.h };
          }
          keep.set(i, n);
          st.layer.appendChild(n.g);
        }
        st.nodes = keep; st.key = key;
      }
      let best = null, bestD = Infinity;
      for (const [i, n] of st.nodes) {
        const p = (t - i * GAP) / HOP;
        const k = Math.floor(p), f = p - k;
        const s = k + Duck.lerp(f, Duck.ease.inOut(f), .6);          // forward, eased per hop
        const x = W / 2 + (s - kc) * step, y = H / 2 + (s - kc) * step * Duck.ISO;
        const lift = Math.sin(Math.PI * f) * n.h * .07;                 // small hop
        const squash = 1 - .05 * Math.cos(Math.PI * f) ** 8;            // tiny squash on landing
        n.g.setAttribute("transform", `translate(${x.toFixed(1)},${y.toFixed(1)})`);
        n.sh.setAttribute("transform", `scale(${(1 - .25 * Math.sin(Math.PI * f)).toFixed(3)})`);
        n.body.setAttribute("transform", `translate(0,${(-lift).toFixed(1)}) scale(1,${squash.toFixed(3)})`);
        const d = Math.hypot(x - W / 2, y - n.h * .4 - H / 2);
        if (d < bestD) { bestD = d; best = n.name; }
      }
      if (best && best !== st.capName) {
        st.capName = best;
        const grp = (DUCK_META[best] && DUCK_META[best].group) || "";
        st.cap.textContent = `${best.toUpperCase()} · ${grp.toUpperCase()}`;
      }
    },
  });

  Saver.mode("parade", mode("day"));
  Saver.mode("parade-night", mode("night"));
})();
