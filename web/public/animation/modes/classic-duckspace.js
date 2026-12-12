// Classic: Flying Through Duckspace (homage to the motion of "Flying Through Space" / "Flying Windows").
// Points stream out of the centre with perspective. Far points are dots; near "duck" slots turn into
// small kit ducks that grow and leave the screen. Every slot is deterministic: its path in cycle k
// comes from Duck.rng(slot, k), and the travelled depth D(t) is a closed-form integral of the speed.
(() => {
  const N = 320;             // particle slots
  const DUCK_SHARE = .26;    // part of the slots that become ducks when near
  const Z_FAR = 6, Z_NEAR = .12;
  const VARIANTS = ["duck", "flying", "station", "mint", "pink", "flying", "gold", "white", "flying", "red", "purple"];
  const TINT = { duck: "#ffdc00", flying: "#ffdc00", station: "#ff6700", mint: "#5fd3a5", pink: "#ff7fbf",
                 gold: "#e0b000", white: "#f4f1ea", red: "#e0302a", purple: "#8a5cd6" };
  const GREYS = ["#3a3d44", "#5d616a", "#8a8f99", "#b9bdc4", "#e4e6ea", "#ffffff"];
  let st;

  // Travelled depth: speed 1 + .35 sin(.17t) + .15 sin(.41t + 1), integrated in closed form.
  const D = (t) => t + .35 * (1 - Math.cos(.17 * t)) / .17 + .15 * (Math.cos(1) - Math.cos(.41 * t + 1)) / .41;

  Saver.mode("duck-space", {
    set: "classic", title: "Flying Through Duckspace", seconds: 40,
    setup(stage, W, H) {
      // One def per variant and direction, 100 px high, centred on (0,0). Ducks are drawn with <use>.
      let defs = "";
      for (const v of new Set(VARIANTS)) {
        defs += `<g id="ds-${v}-r">${Duck.place(v, 0, 0, 100, { shadow: "drop" })}</g>`;
        defs += `<g id="ds-${v}-l">${Duck.place(v, 0, 0, 100, { shadow: "drop", flip: true })}</g>`;
      }
      let body = "";
      for (let i = 0; i < N; i++) body += `<g><line stroke-linecap="round" display="none"/><circle r="1" display="none"/><use display="none"/></g>`;
      stage.innerHTML = `<defs>${defs}</defs><rect width="${W}" height="${H}" fill="#000"/><g id="ds">${body}</g>`;
      const r0 = Duck.rng(7);
      const slots = [...stage.querySelector("#ds").children].map((g, i) => ({
        line: g.children[0], dot: g.children[1], use: g.children[2],
        duck: r0() < DUCK_SHARE, streak: r0() < .12,
        rate: .17 + r0() * .1,        // cycles per unit of D
        off: r0(), seed: i * 7919 + 13, cyc: null, vis: {},
      }));
      st = { W, H, slots, f: Math.max(W, H) * .5 };
    },
    draw(t) {
      const { W, H, f } = st;
      const cx = W / 2 + Math.sin(t * .07) * W * .02, cy = H / 2 + Math.sin(t * .053 + 2) * H * .02;
      const d = D(t) * 1.15;
      // write an attribute only when its value changes ("name:tag" keys share one attribute name)
      const set = (s, el, k, v) => { if (s.vis[k] !== v) { el.setAttribute(k.split(":")[0], v); s.vis[k] = v; } };
      for (const s of st.slots) {
        const u = d * s.rate + s.off, k = Math.floor(u), p = u - k;
        if (k !== s.cyc) {     // new cycle: new direction and variant
          const r = Duck.rng(s.seed + k * 104729);
          const a = r() * Math.PI * 2, rad = s.duck ? .18 + r() * .9 : .03 + r() * 1.1;
          s.X = Math.cos(a) * rad * 1.25; s.Y = Math.sin(a) * rad * .8;
          s.v = VARIANTS[Math.floor(r() * VARIANTS.length)];
          s.spin = (r() - .5) * 30;
          s.cyc = k;
        }
        const z = Z_FAR - (Z_FAR - Z_NEAR) * p;
        const x = cx + s.X * f / z, y = cy + s.Y * f / z;
        const size = H / 1080 / z;            // 1 at z = 1 on a 1080 screen
        const off = x < -300 || x > W + 300 || y < -300 || y > H + 300;
        const mode = off ? "none" : s.duck && size > .42 ? "duck" : "dot";
        if (mode === "dot") {
          set(s, s.dot, "r", Math.min(4, 1.2 * size + .35).toFixed(1));
          set(s, s.dot, "cx", x.toFixed(1));
          set(s, s.dot, "cy", y.toFixed(1));
          set(s, s.dot, "fill", s.duck && size > .2 ? TINT[s.v] : GREYS[Math.min(GREYS.length - 1, Math.floor(size * 7))]);
        }
        set(s, s.dot, "display:d", mode === "dot" ? "inline" : "none");
        // streak: from a slightly farther point on the same ray to now
        const streak = s.streak && mode === "dot" && size > .3;
        if (streak) {
          const z2 = z * 1.22;
          set(s, s.line, "x1", (cx + s.X * f / z2).toFixed(1));
          set(s, s.line, "y1", (cy + s.Y * f / z2).toFixed(1));
          set(s, s.line, "x2", x.toFixed(1));
          set(s, s.line, "y2", y.toFixed(1));
          set(s, s.line, "stroke", GREYS[Math.min(GREYS.length - 2, Math.floor(size * 5))]);
          set(s, s.line, "stroke-width", Math.min(3, size * 1.4 + .4).toFixed(1));
        }
        set(s, s.line, "display:l", streak ? "inline" : "none");
        if (mode === "duck") {
          const h = Math.min(H * .5, 46 * size);     // px
          set(s, s.use, "href", `#ds-${s.v}-${s.X < 0 ? "l" : "r"}`);
          set(s, s.use, "transform", `translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${(s.spin * p).toFixed(1)}) scale(${(h / 100).toFixed(3)})`);
        }
        set(s, s.use, "display:u", mode === "duck" ? "inline" : "none");
      }
    },
  });
})();
