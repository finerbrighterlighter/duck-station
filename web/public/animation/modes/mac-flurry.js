// Mac homage: Duck Flurry (the motion of the glowing light streams of old OS X).
// 5 streams swirl around one slowly moving centre. Each stream head moves on a sum of sines; its body
// is the head's own past (points at t - k*DT), so the curve is a pure function of t.
// Glow without filters: 3 stacked strokes per stream (wide + faint, medium, thin bright core),
// the wide glow and the core cover only the newer part of the trail, so each stream tapers to its tail.
// Each stream belongs to a kit colour variant; its colour is that variant's lightest body fill, lifted
// so it glows on black. Each stream swaps to a new variant every EPOCH seconds (staggered per stream),
// with a FADE-second colour blend, so the set of colours keeps changing.
// Every PER seconds that stream's variant duck rides the head of one stream for a few seconds
// (the yellow stream uses the kit "flying" duck; other colours use the plain colour duck).
(() => {
  const N = 5, PTS = 50, DT = .05, PER = 10, EPOCH = 12.5, FADE = 2;
  // 10 variants: with index 2*stream + epoch, the 5 streams never show the same variant at once.
  const VARS = ["station", "red", "mint", "pink", "purple", "invert", "gold", "green", "pastel", "navy"];
  let st;

  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const lum = ([r, g, b]) => .2126 * r + .7152 * g + .0722 * b;
  function toHsl([r, g, b]) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (!d) return [0, 0, l];
    const s = d / (1 - Math.abs(2 * l - 1));
    const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, s, l];
  }
  // Plumage colour of a variant: the lightest fill in its "body" group.
  function plumage(name) {
    const b = Duck.get(name).groups.find((g) => g.id === "body");
    const fills = b ? [...b.svg.matchAll(/fill="(#[0-9a-fA-F]{6})"/g)].map((m) => rgb(m[1])) : [];
    return fills.length ? fills.reduce((a, c) => (lum(c) > lum(a) ? c : a)) : rgb("#ffdc00");
  }
  // Which variant stream i shows at time t, and the blend (0..1) from the previous one.
  function variantAt(i, t) {
    const tt = t + i * (EPOCH / N), e = Math.floor(tt / EPOCH);
    const v = (k) => ((2 * i + k) % VARS.length + VARS.length) % VARS.length;
    return { cur: v(e), prev: v(e - 1), mix: Duck.ease.inOut(Duck.span(tt - e * EPOCH, 0, FADE)), start: e * EPOCH - i * (EPOCH / N) };
  }

  // Centre of the swirl.
  const centre = (t) => [
    .5 + .16 * Math.sin(t * .13 + 1) + .05 * Math.sin(t * .31),
    .5 + .14 * Math.sin(t * .17 + 2) + .04 * Math.cos(t * .27),
  ];

  // Smooth path through the points: quadratic curves between midpoints.
  function smooth(p, n) {
    let d = `M${p[0][0].toFixed(1)} ${p[0][1].toFixed(1)}`;
    for (let i = 1; i < n - 1; i++) {
      const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2;
      d += `Q${p[i][0].toFixed(1)} ${p[i][1].toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
    }
    return d;
  }

  Saver.mode("duck-flurry", {
    set: "mac", title: "Duck Flurry", seconds: 40,
    setup(stage, W, H) {
      const r = Duck.rng(1984), s = H / 1080;
      const streams = [0, 1, 2, 3, 4].map(() => ({
        terms: [0, 1, 2].map((j) => ({
          ax: (j ? .45 / j : 1) * (.6 + r() * .4), ay: (j ? .45 / j : 1) * (.6 + r() * .4),
          fx: (.35 + r() * .5) * (j + 1) * (r() < .5 ? -1 : 1), fy: (.35 + r() * .5) * (j + 1) * (r() < .5 ? -1 : 1),
          px: r() * 6.3, py: r() * 6.3,
        })),
      }));
      const R = Math.min(W, H) * .30;
      let body = "";
      streams.forEach((_, i) => {
        body += `<g data-i="${i}" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
          `<path stroke-width="${(58 * s).toFixed(1)}" opacity=".22"/>` +
          `<path stroke-width="${(12 * s).toFixed(1)}" opacity=".55"/>` +
          `<path stroke-width="${(5 * s).toFixed(1)}" opacity=".95"/></g>`;
      });
      const glow = `<radialGradient id="fl-core"><stop offset="0" stop-color="#fff6cc" stop-opacity=".55"/>` +
        `<stop offset=".35" stop-color="#ffdc00" stop-opacity=".18"/><stop offset="1" stop-color="#ff6700" stop-opacity="0"/></radialGradient>`;
      const dh = H * .085;
      const rider = (v) => (v === "station" ? "flying" : v);
      const defs = VARS.map((v) => `<g id="fl-${v}-r">${Duck.place(rider(v), 0, 0, 100, { shadow: "drop" })}</g>` +
        `<g id="fl-${v}-l">${Duck.place(rider(v), 0, 0, 100, { shadow: "drop", flip: true })}</g>`).join("");
      const plum = VARS.map((v) => toHsl(plumage(v)));
      stage.innerHTML = `<defs>${glow}${defs}</defs>` +
        `<rect width="${W}" height="${H}" fill="#000"/>` +
        `<circle id="fl-glow" r="${(R * .55).toFixed(0)}" fill="url(#fl-core)"/>` +
        `<g id="fl">${body}</g><use id="fl-duck" href="#fl-station-r" opacity="0"/>`;
      const groups = [...stage.querySelectorAll("#fl > g")];
      streams.forEach((sm, i) => { sm.paths = [...groups[i].children]; sm.d = ["", "", ""]; sm.col = ""; });
      st = { W, H, R, dh, streams, plum, glow: stage.querySelector("#fl-glow"), duck: stage.querySelector("#fl-duck"), cache: {} };
    },
    draw(t) {
      const { W, H, R, streams } = st;
      const head = (sm, tt) => {
        const [cx, cy] = centre(tt);
        let x = 0, y = 0;
        for (const q of sm.terms) { x += q.ax * Math.sin(q.fx * tt + q.px); y += q.ay * Math.sin(q.fy * tt + q.py); }
        return [cx * W + x * R, cy * H + y * R];
      };
      streams.forEach((sm, i) => {
        const p = [];
        for (let k = 0; k < PTS; k++) p.push(head(sm, t - k * DT));
        const ds = [smooth(p, Math.round(PTS * .55)), smooth(p, PTS), smooth(p, Math.round(PTS * .45))];
        ds.forEach((d, j) => { if (d !== sm.d[j]) { sm.paths[j].setAttribute("d", d); sm.d[j] = d; } });
        // Blend hue/saturation/lightness from the previous variant (shortest way round the hue circle).
        const { cur, prev, mix } = variantAt(i, t), a = st.plum[prev], b = st.plum[cur];
        const dh = ((b[0] - a[0] + 540) % 360) - 180;
        const h = Math.round((a[0] + dh * mix + 360) % 360), sat = Duck.lerp(a[1], b[1], mix), l = Duck.lerp(a[2], b[2], mix);
        // keep colour in the glow (grey-ish variants stay pale) and lift dark plumage so it shows on black
        const S = Math.round(Math.min(100, sat * 100)), L = Math.max(l, .5);
        const col = `${h},${S},${Math.round(L * 100)}`;
        if (col !== sm.col) {
          sm.paths[0].setAttribute("stroke", `hsl(${h},${S}%,${Math.round(Math.max(L, .55) * 100)}%)`);
          sm.paths[1].setAttribute("stroke", `hsl(${h},${S}%,${Math.round(Math.min(.8, L + .08) * 100)}%)`);
          sm.paths[2].setAttribute("stroke", `hsl(${h},${S}%,${Math.round(Math.min(.93, L + .3) * 100)}%)`);
          sm.col = col;
        }
      });
      const [cx, cy] = centre(t);
      const gt = `translate(${(cx * W).toFixed(1)},${(cy * H).toFixed(1)})`;
      if (gt !== st.cache.g) { st.glow.setAttribute("transform", gt); st.cache.g = gt; }

      // The rider: from 2 s to 7 s of each PER-second slot, on the first stream from (slot mod N)
      // whose variant does not change during that window; the rider is that variant's duck.
      const slot = Math.floor(t / PER), u = t % PER, w0 = slot * PER + 1.5, w1 = slot * PER + 7.5;
      let ri = slot % N;
      for (let k = 0; k < N; k++) {
        const i = (slot + k) % N, v = variantAt(i, w0);
        if (v.start + EPOCH > w1 && v.start + FADE < w0) { ri = i; break; }
      }
      const op = (Duck.span(u, 2, 2.6) * (1 - Duck.span(u, 6.4, 7))).toFixed(2);
      if (op !== st.cache.op) { st.duck.setAttribute("opacity", op); st.cache.op = op; }
      if (+op > 0) {
        const sm = streams[ri], v = VARS[variantAt(ri, t).cur];
        const [x, y] = head(sm, t), [x2] = head(sm, t - .05);
        const href = `#fl-${v}-${x < x2 ? "l" : "r"}`;
        if (href !== st.cache.href) { st.duck.setAttribute("href", href); st.cache.href = href; }
        const tr = `translate(${x.toFixed(1)},${(y - st.dh * .25).toFixed(1)}) scale(${(st.dh / 100).toFixed(3)})`;
        if (tr !== st.cache.tr) { st.duck.setAttribute("transform", tr); st.cache.tr = tr; }
      }
    },
  });
})();
