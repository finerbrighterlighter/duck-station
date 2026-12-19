// Classic homage: Duck XP. A duck logo lockup fades in at a spot on black, drifts a few pixels,
// fades out and comes back somewhere else. Every third appearance wears a Colour variant.
(() => {
  const P = 8;                       // seconds per appearance: 1 in, 6 hold, 1 out
  const N = 64;                      // appearances precomputed (cycle repeats after this)
  let st;

  Saver.mode("duck-xp", {
    set: "classic", title: "Duck XP", seconds: 40,
    setup(stage, W, H) {
      const dh = H * .22, fs = Math.round(H * .034), gap = H * .02;
      const d = Duck.get("duck");
      const dw = dh * (d.bbox[2] - d.bbox[0]) / (d.bbox[3] - d.bbox[1]);
      const lw = Math.max(dw, fs * 4 * .62 + fs * .3 * 3), lh = dh + gap + fs;
      const colours = Duck.group("Colour").filter((n) => !/^(ink|night|invert|navy|station)$/.test(n));
      const r = Duck.rng(4242);
      const m = H * .06;               // margin so the drift never touches the edge
      const spots = [];
      for (let i = 0; i < N; i++) {
        let x, y, tries = 0;
        do {
          x = m + lw / 2 + r() * (W - 2 * m - lw);
          y = m + r() * (H - 2 * m - lh);
          tries++;
        } while (i > 0 && tries < 50 && Math.abs(x - spots[i - 1].x) < lw * 1.3 && Math.abs(y - spots[i - 1].y) < lh * 1.3);
        const a = r() * Math.PI * 2, dist = H * (.008 + r() * .01);
        spots.push({ x, y, dx: Math.cos(a) * dist, dy: Math.sin(a) * dist,
                     name: i % 3 === 2 ? colours[(i / 3 | 0) % colours.length] : "duck" });
      }
      stage.innerHTML = `<rect width="${W}" height="${H}" fill="#000"/><g id="xp" opacity="0"></g>`;
      st = { W, H, dh, fs, gap, lw, spots, g: stage.querySelector("#xp"), built: -1 };
    },
    draw(t) {
      const n = Math.floor(t / P), u = t % P, s = st.spots[n % N];
      if (st.built !== n) {
        const { dh, fs, gap } = st;
        st.g.innerHTML = Duck.place(s.name, 0, dh / 2, dh, { shadow: "drop" }) +
          Duck.text(0, dh + gap + fs * .8, "duck", fs, "#c4c6ca", { anchor: "middle", spacing: fs * .3, weight: 500 });
        st.built = n; st.tr = st.op = null;
      }
      const k = Duck.span(u, 1, 7);
      const op = (Duck.ease.inOut(Duck.span(u, 0, 1)) * (1 - Duck.ease.inOut(Duck.span(u, 7, 8)))).toFixed(3);
      const tr = `translate(${(s.x + s.dx * k).toFixed(1)},${(s.y + s.dy * k).toFixed(1)})`;
      if (tr !== st.tr) { st.g.setAttribute("transform", tr); st.tr = tr; }
      if (op !== st.op) { st.g.setAttribute("opacity", op); st.op = op; }
    },
  });
})();
