// Classic homage: 3D Quack. A word made of iso cubes swings around the vertical axis and tumbles a bit.
// Every 12 s the cubes fly into the next word (QUACK, DUCK, WADDLE) while the word spins once.
// A small kit duck rides on top. Fake 3D: each cube centre gets a real 3D rotation and an iso projection;
// each cube is drawn as a fixed iso hexagon (<use>), sorted by depth every frame. The <use> nodes are reused:
// node k always shows the k-th cube from the back, so the DOM never reorders (only the duck node moves).
(() => {
  const FONT = {
    Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
    U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    W: ["10001", "10001", "10001", "10101", "10101", "10101", "01010"],
    L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  };
  const WORDS = ["QUACK", "DUCK", "WADDLE"];
  const PER = 12;      // seconds per word
  const MORPH = 2.2;   // seconds of the fly-over at the start of a word
  const DEPTH = 1;     // cubes deep
  const PAL = [        // [top, left, right] faces
    ["#ffe866", "#ffc400", "#e08e00"],
    ["#ffa15c", "#ff6700", "#c24800"],
  ];
  const TH0 = -Math.PI / 4;   // yaw at which the word reads straight across the screen
  let st;

  // Cubes of one word, centred: {x, y, z, c} with z up; the word runs along +x.
  function wordCubes(w) {
    const cols = w.length * 6 - 1, out = [];
    [...w].forEach((ch, li) => FONT[ch].forEach((row, r) => [...row].forEach((v, k) => {
      if (v !== "1") return;
      for (let d = 0; d < DEPTH; d++) out.push({ x: li * 6 + k - (cols - 1) / 2, y: d - (DEPTH - 1) / 2, z: 3 - r, c: li % 2 });
    })));
    out.sort((a, b) => a.x - b.x || a.z - b.z || a.y - b.y);
    // the duck stands on the top-row cube nearest the middle (back row)
    const tops = out.filter((q) => q.z === 3);
    const seat = tops.reduce((b, q) => (Math.abs(q.x) < Math.abs(b.x) ? q : b), tops[0]);
    return { cubes: out, cols, seat: { x: seat.x, y: (DEPTH - 1) / 2 * 0, z: 3.5 } };
  }

  // Cube size so a word fills about 70 % of the width (it reads across at 1.2247 e per column).
  const sizeFor = (wd) => Math.min(st.W * 0.66 / (wd.cols * 1.2247), st.H * 0.042);

  // Rotation: yaw about z, then tilt about the screen-horizontal axis (1, -1, 0)/√2.
  function rotator(yaw, tilt) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt), stt = Math.sin(tilt);
    const ux = Math.SQRT1_2, uy = -Math.SQRT1_2;
    return (x, y, z) => {
      const X = x * cy - y * sy, Y = x * sy + y * cy, Z = z;
      // Rodrigues about u (uz = 0)
      const dot = ux * X + uy * Y;
      const cx = uy * Z, cyy = -ux * Z, cz = ux * Y - uy * X;   // u × v
      return [X * ct + cx * stt + ux * dot * (1 - ct), Y * ct + cyy * stt + uy * dot * (1 - ct), Z * ct + cz * stt];
    };
  }

  // Position of pool slot i in word wd (slots spread proportionally over the word's cubes).
  const slotIn = (wd, i, n) => wd.cubes[Math.min(wd.cubes.length - 1, Math.floor(i * wd.cubes.length / n))];

  Saver.mode("duck-text3d", {
    set: "classic", title: "3D Quack", seconds: 40,
    setup(stage, W, H) {
      const face = (p) => `<path d="M0 0L.866 -.5L0 -1L-.866 -.5Z" fill="${p[0]}" stroke="${p[0]}"/>` +
        `<path d="M-.866 -.5L0 0L0 1L-.866 .5Z" fill="${p[1]}" stroke="${p[1]}"/>` +
        `<path d="M0 0L.866 -.5L.866 .5L0 1Z" fill="${p[2]}" stroke="${p[2]}"/>`;
      const defs = `<defs><linearGradient id="q3bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="${Duck.C.graphite}"/></linearGradient>` +
        PAL.map((p, i) => `<g id="q3c${i}" stroke-width=".03" stroke-linejoin="round">${face(p)}</g>`).join("") + `</defs>`;
      const words = WORDS.map(wordCubes);
      const n = Math.max(...words.map((w) => w.cubes.length));
      let uses = "";
      for (let i = 0; i < n; i++) uses += `<use href="#q3c0"/>`;
      stage.innerHTML = defs + `<rect width="${W}" height="${H}" fill="url(#q3bg)"/><g id="q3">${uses}</g>`;
      const g = stage.querySelector("#q3");
      const duck = document.createElementNS("http://www.w3.org/2000/svg", "g");
      duck.innerHTML = `<g>${Duck.svg("duck")}</g>`;
      g.appendChild(duck);
      // scatter start for the first word: a wide cloud
      const r = Duck.rng(5);
      const scatter = Array.from({ length: n }, () => ({ x: (r() - .5) * 50, y: (r() - .5) * 24, z: -9 - r() * 12, c: r() < .5 ? 0 : 1 }));
      st = { W, H, words, n, g, duck, duckIn: duck.firstChild, uses: [...g.querySelectorAll("use")], scatter,
             cache: Array.from({ length: n }, () => ({})), duckAt: -1, items: Array.from({ length: n }, () => ({})) };
    },
    draw(t) {
      const { W, H, n, words } = st;
      const k = Math.floor(t / PER), u = t - k * PER;
      const to = words[k % words.length], from = k === 0 ? null : words[(k - 1) % words.length];
      const m = Duck.span(u, 0, MORPH);
      // yaw: slow swing; one full turn during each change of word (the word pulls back a little meanwhile)
      const sp = from ? Duck.span(u, 0.1, MORPH + 0.3) : 1;
      const spin = Duck.ease.inOut(sp) * Math.PI * 2;
      const e = (from ? Duck.lerp(sizeFor(from), sizeFor(to), Duck.ease.inOut(m)) : sizeFor(to)) * (1 - 0.3 * Math.sin(Math.PI * sp));
      const yaw = TH0 + 0.5 * Math.sin(t * 0.42) + spin;
      const tilt = 0.2 * Math.sin(t * 0.31 + 0.8);
      const R = rotator(yaw, tilt);
      const cx = W / 2, cy = H * 0.5 + Math.sin(t * 0.5) * H * 0.02;
      const proj = (x, y, z) => [cx + (x - y) * 0.866 * e, cy + (x + y) * 0.5 * e - z * e];

      const items = st.items;
      for (let i = 0; i < n; i++) {
        const b = slotIn(to, i, n);
        let x = b.x, y = b.y, z = b.z, c = b.c;
        if (m < 1) {
          const a = from ? slotIn(from, i, n) : st.scatter[i];
          // left-to-right wave; each cube flies on an arc
          const s0 = (i / n) * 0.45 * MORPH, p = Duck.ease.inOut(Duck.span(u, s0, s0 + MORPH * 0.55));
          x = Duck.lerp(a.x, b.x, p); y = Duck.lerp(a.y, b.y, p); z = Duck.lerp(a.z, b.z, p) + Math.sin(Math.PI * p) * (from ? 4 : 0);
          c = p < .5 ? a.c : b.c;
        }
        const [X, Y, Z] = R(x, y, z);
        const it = items[i];
        it.d = X + Y + Z; it.X = X; it.Y = Y; it.Z = Z; it.c = c;
      }
      const order = items.slice().sort((a, b) => a.d - b.d);

      // duck: on the seat cube; hops over to the new seat during the change
      const sa = from ? from.seat : to.seat, sb = to.seat;
      const hp = from ? Duck.ease.inOut(Duck.span(u, 0.2, MORPH)) : 1;
      const dz = from ? Math.sin(Math.PI * hp) * 5 : (1 - Duck.ease.bounce(Duck.span(u, MORPH * .6, MORPH + .6))) * 14;
      const [DX, DY, DZ] = R(Duck.lerp(sa.x, sb.x, hp), 0, Duck.lerp(sa.z, sb.z, hp) + dz);
      const dd = DX + DY + DZ + 0.75;
      const fwd = R(1, 0, 0), flip = fwd[0] - fwd[1] < 0;   // face the reading direction on screen
      const [dsx, dsy] = proj(DX, DY, DZ);
      const tr = Duck.transform("duck", dsx, dsy + e * .5, e * 3.4, { anchor: "ground", flip });
      if (tr !== st.duckTr) { st.duckIn.setAttribute("transform", tr); st.duckTr = tr; }

      let behind = 0;
      order.forEach((it, j) => {
        if (it.d < dd) behind = j + 1;
        const [sx, sy] = proj(it.X, it.Y, it.Z);
        const tf = `translate(${sx.toFixed(1)} ${sy.toFixed(1)}) scale(${e.toFixed(2)})`;
        const ca = st.cache[j];
        if (tf !== ca.tf) { st.uses[j].setAttribute("transform", tf); ca.tf = tf; }
        if (it.c !== ca.c) { st.uses[j].setAttribute("href", "#q3c" + it.c); ca.c = it.c; }
      });
      if (behind !== st.duckAt) { st.g.insertBefore(st.duck, st.uses[behind] || null); st.duckAt = behind; }
    },
  });
})();
