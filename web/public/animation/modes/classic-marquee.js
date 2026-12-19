// Classic: Quack Marquee (homage to the motion of "Scrolling Marquee").
// A line of iso cube letters (own 5x7 font) scrolls right to left. Each glyph is one <g> in <defs>;
// a small pool of <use> (only the letters on screen) shows it. Per frame the pool group gets one new
// transform; the hrefs change only when a letter leaves the screen. A kit duck hops along the tops.
(() => {
  const TEXT = "QUACK  ·  DUCK STATION  ·  ";
  const FONT = {
    Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
    U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
    O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    N: ["10001", "10001", "11001", "10101", "10011", "10001", "10001"],
    "·": ["00000", "00000", "00100", "01110", "00100", "00000", "00000"],
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  };
  const FACES = { // [top, left, right]
    q: ["#ffdc00", "#ffb400", "#ff8c00"],
    d: ["#ffb15c", "#ff6700", "#c94f00"],
    dot: ["#f4f1ea", "#d9d4c7", "#b9b3a4"],
    plinth: ["#1d3f86", "#13306a", "#0d2453"],
  };
  const COLS = 6;          // columns per glyph (5 + 1 gap)
  const HOP = 3;           // columns per duck hop
  let st;

  // Iso prism of height h; (0,0) is its bottom vertex. Columns sit on the screen-horizontal diagonal.
  function prism(x, y, e, h, f) {
    const c = e * .866, s = e * .5, P = (a, b) => `${(x + a).toFixed(1)} ${(y + b).toFixed(1)}`;
    return `<path d="M${P(0, -h)}L${P(c, -h - s)}L${P(0, -h - 2 * s)}L${P(-c, -h - s)}Z" fill="${f[0]}"/>` +
           `<path d="M${P(-c, -h - s)}L${P(0, -h)}L${P(0, 0)}L${P(-c, -s)}Z" fill="${f[1]}"/>` +
           `<path d="M${P(0, -h)}L${P(c, -h - s)}L${P(c, -s)}L${P(0, 0)}Z" fill="${f[2]}"/>`;
  }

  // Face colours of the character at index i of TEXT: QUACK yellow, DUCK STATION orange, dots white.
  const word = (i) => (TEXT[i] === "·" ? "dot" : i < 5 ? "q" : "d");

  Saver.mode("duck-marquee", {
    set: "classic", title: "Quack Marquee", seconds: 40, portrait: "fit",
    setup(stage, W, H) {
      const e = H * .025, cp = e * 1.732, cw = COLS * cp;
      // one glyph def per (character, colour); local origin = bottom vertex of column 0, row 0
      let defs = "";
      const ids = TEXT.split("").map((ch, i) => `mq-${word(i)}-${ch === " " ? "sp" : ch === "·" ? "dot" : ch}`);
      const done = new Set();
      TEXT.split("").forEach((ch, i) => {
        if (done.has(ids[i])) return;
        done.add(ids[i]);
        let g = "";
        for (let X = 0; X < COLS; X++) g += prism(X * cp, e, e, e, FACES.plinth);
        for (let Z = 0; Z < 7; Z++) {          // bottom row first: upper prisms cover lower top faces
          const row = FONT[ch][6 - Z];
          for (let X = 0; X < 5; X++) if (row[X] === "1") g += prism(X * cp, -2 * e * Z, e, 2 * e, FACES[word(i)]);
        }
        defs += `<g id="${ids[i]}">${g}</g>`;
      });
      // column heights (rows of cubes) along the whole text, for the duck
      const heights = [];
      TEXT.split("").forEach((ch) => {
        for (let X = 0; X < COLS; X++) {
          let n = 0;
          if (X < 5) for (let r = 0; r < 7; r++) if (FONT[ch][r][X] === "1") { n = 7 - r; break; }
          heights.push(n);
        }
      });
      const K = Math.ceil(W / cw) + 2;
      let pool = "";
      for (let j = 0; j < K; j++) pool += `<use x="${(j * cw).toFixed(1)}" href="#${ids[0]}"/>`;
      const grad = `<linearGradient id="mqbg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000d26"/>` +
                   `<stop offset=".55" stop-color="#00205b"/><stop offset="1" stop-color="#000d26"/></linearGradient>`;
      stage.innerHTML = `<defs>${grad}${defs}</defs><rect width="${W}" height="${H}" fill="url(#mqbg)"/>` +
        `<g id="mqw"><g id="mqp">${pool}</g><g id="mqd"><g></g><g></g></g></g>`;
      const duck = stage.querySelector("#mqd");
      duck.children[0].innerHTML = Duck.svg("duck");
      duck.children[1].innerHTML = Duck.svg("quack");
      st = { W, H, e, cp, cw, ids, heights, K,
        wall: stage.querySelector("#mqw"), pool: stage.querySelector("#mqp"), uses: [...stage.querySelector("#mqp").children],
        ducks: [...duck.children], base: null, last: {} };
      st.speed = W * .105;          // px per second
    },
    draw(t) {
      const { W, H, e, cp, cw, ids, heights } = st;
      const n = TEXT.length;
      const S = t * st.speed;                         // text scrolled so far (px)
      const x0 = -cw * .5;                            // text already fills the screen at t = 0 (loops forever)
      // pool: letter j shows text index base + j; only hrefs change, and only when a letter leaves
      const base = Math.floor((S - x0) / cw);
      if (base !== st.base) {
        st.uses.forEach((u, j) => u.setAttribute("href", `#${ids[(base + j) % n]}`));
        st.base = base;
      }
      const wy = H * .66 + Math.sin(t * .05) * H * .035 + Math.sin(t * .021 + 1) * H * .015;  // baseline wander
      const wx = x0 - S + base * cw;
      const tr = `translate(${wx.toFixed(1)},${wy.toFixed(1)})`;
      if (tr !== st.last.p) { st.pool.setAttribute("transform", tr); st.last.p = tr; }

      // duck: fixed near 35% from left; hops every HOP columns, lands on the highest column under its feet
      const dx = W * .35;
      const col = (dx - (x0 - S)) / cp;               // text column under the duck (may be negative)
      const hAt = (c) => heights[((Math.round(c) % heights.length) + heights.length) % heights.length];
      const foot = (c) => Math.max(hAt(c - 1), hAt(c), hAt(c + 1));
      const ground = (nrows) => -2 * e * nrows - e * .35;    // feet y relative to the baseline
      const k = Math.floor(col / HOP), f = col / HOP - k;
      const c0 = k * HOP, c1 = c0 + HOP;
      let top = 0;
      for (let c = c0 - 1; c <= c1 + 1; c++) top = Math.max(top, hAt(c));
      const g0 = ground(foot(c0)), g1 = ground(foot(c1));
      const apex = ground(top) - e * 1.4;
      const ctrl = 2 * apex - .5 * (g0 + g1);         // quadratic curve through g0, apex (f = .5) and g1
      const y = (1 - f) * (1 - f) * g0 + 2 * f * (1 - f) * ctrl + f * f * g1;
      const ci = Math.floor(((Math.round(col) % heights.length) + heights.length) % heights.length / COLS);
      const quack = ci < 5 ? 1 : 0;    // over the word QUACK: beak open
      const dtr = Duck.transform("duck", dx, wy + y, e * 6.5, { anchor: "ground" });
      if (dtr !== st.last.d) { st.ducks.forEach((d) => d.setAttribute("transform", dtr)); st.last.d = dtr; }
      if (quack !== st.last.q) {
        st.ducks[0].setAttribute("display", quack ? "none" : "inline");
        st.ducks[1].setAttribute("display", quack ? "inline" : "none");
        st.last.q = quack;
      }
    },
  });
})();
