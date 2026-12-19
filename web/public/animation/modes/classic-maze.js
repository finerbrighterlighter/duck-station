// Classic homage: Duck Maze. A perfect maze seen from above in isometric: low walls on a plinth.
// A kit variant duck hops along the solved path (with a few peeks into dead ends) to the goal at the exit.
// Then the walls sink, a new maze rises, and the next duck drops in at the start.
// Each round has its own duck and a landscape that loosely matches it (hedges, snow, brick, sandstone …).
// Depth: walls are grouped per diagonal (i + j); blocks on one diagonal never overlap, so each diagonal is
// three merged paths. The duck node moves between diagonal groups only when its diagonal changes.
(() => {
  const SIZES = [11, 12, 10, 13];   // maze cells per side, per round
  const RISE = 1.9;                 // walls rise, duck drops in
  const END = 2.4;                  // celebrate + sink
  const HEDGE = 0.5;                // wall height (block edge = 1)
  // Landscapes: wall faces, floor and tiles, plinth sides, goal (outer, inner, ring), background and dots.
  const THEMES = {
    hedge: { top: "#62b84f", left: "#3f8c3a", right: "#2c6a2f", floor: "#d9caa3", tile: "#f1e7cf", plinthL: "#b3a079", plinthR: "#8f7f5d",
             start: "#e6d3a6", goal: ["#2f7fc8", "#6fb9ec", "#d8f0ff"], bg: "#17191d", dot: "#25292f" },
    snow:  { top: "#fbfdff", left: "#d3e0ec", right: "#aabdd0", floor: "#7fa8c8", tile: "#b3d2e8", plinthL: "#7ea3c2", plinthR: "#5f84a6",
             start: "#c2dcee", goal: ["#f4f9ff", "#17344f", "#bfe3ff"], bg: "#0d1b2e", dot: "#1a2c45" },
    brick: { top: "#c4553f", left: "#93382d", right: "#6f2a22", floor: "#e8dcc2", tile: "#f8f1e1", plinthL: "#a8875a", plinthR: "#7f6440",
             start: "#efdcb5", goal: ["#d9b25c", "#3d9ad6", "#ffffff"], fountain: true, bg: "#1d1514", dot: "#2e2220" },
    sand:  { top: "#e8bf83", left: "#c6914f", right: "#9f6c37", floor: "#e5cc97", tile: "#f3e1b6", plinthL: "#b98f52", plinthR: "#916b38",
             start: "#ecd3a0", goal: ["#3aa39a", "#7fd6c8", "#e6fff9"], bg: "#1b1712", dot: "#2b241b" },
    stone: { top: "#6b6977", left: "#4b4955", right: "#34323c", floor: "#30333b", tile: "#454a54", plinthL: "#25272d", plinthR: "#1b1c21",
             start: "#3e424b", goal: ["#ff6700", "#ffb000", "#ffdc00"], bg: "#0c0b10", dot: "#1a1820" },
    coral: { top: "#ff9b85", left: "#26aea3", right: "#1b857c", floor: "#efd9a8", tile: "#fbedc9", plinthL: "#c9aa6e", plinthR: "#a3864e",
             start: "#f5e0b2", goal: ["#1f8fd0", "#5fd0e8", "#ffffff"], bg: "#0f2230", dot: "#1a3242" },
    lab:   { top: "#ffffff", left: "#dde2e8", right: "#b6bec8", floor: "#7d848d", tile: "#a3aab3", plinthL: "#6c737c", plinthR: "#555b63",
             start: "#b2b8c0", goal: ["#6ddbb0", "#c9f5e4", "#ffffff"], bg: "#14171c", dot: "#22262d" },
  };
  const THEME_ORDER = ["hedge", "snow", "brick", "sand", "stone", "coral", "lab"];
  const THEME_OF = {
    snow: "norway-winter santa aurora nisse paaske winter beanie scarf viking russ norway syttende-mai white",
    brick: "burmese burmese-longyi burmese-flag burmese-flag-old thai thai-flag myanmar-flag myanmar-flag-old thadingyut tazaungdaing htamane mont-lone-yay-baw lunar-new-year red",
    sand: "ghana-visit suitcase sunglasses earth-day photographer brown gold thanksgiving crown",
    stone: "halloween night invert popcorn deadline",
    coral: "summer songkran thingyan mint pink valentine birthday party-hat",
    lab: "lab doctor dentist epidemiologist blood-donor researcher data-engineer data-janitor imputation reviewer-2 phd-student phd-defended published writer librarian ink",
  };
  const CORE = ["foot_r", "foot_l", "body", "tail", "head", "beak"];
  let st, COL = THEMES.hedge;

  // Round order: the landscapes take turns; inside a landscape the ducks come in a seeded shuffle.
  function duckPlan() {
    const themeOf = {};
    for (const [th, names] of Object.entries(THEME_OF)) names.split(" ").forEach((n) => { themeOf[n] = th; });
    const ok = (n) => { const ids = Duck.get(n).groups.map((g) => g.id); return CORE.every((c) => ids.includes(c)) && ids.includes("shadow"); };
    const names = ["Colour", "Props", "Work", "Places", "Seasons"].flatMap((g) => Duck.group(g)).filter(ok);
    const r = Duck.rng(23);
    const lists = Object.fromEntries(THEME_ORDER.map((th) => [th, []]));
    names.forEach((n) => lists[themeOf[n] || "hedge"].push(n));
    for (const L of Object.values(lists)) for (let i = L.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [L[i], L[j]] = [L[j], L[i]]; }
    const plan = [], used = Object.fromEntries(THEME_ORDER.map((th) => [th, 0]));
    for (let k = 0; plan.length < names.length; k++) {
      const th = THEME_ORDER[k % THEME_ORDER.length], L = lists[th];
      if (!L.length) continue;
      plan.push({ theme: th, duck: L[used[th]++ % L.length] });
    }
    return plan;
  }

  // Height to ask Duck.transform for, so the duck's own body (not its props) is h tall.
  function duckScale(name, h) {
    const d = Duck.get(name), bs = d.groups.filter((g) => CORE.includes(g.id)).map((g) => g.bbox);
    const y0 = Math.min(...bs.map((b) => b[1])), y1 = Math.max(...bs.map((b) => b[3]));
    return h * (d.bbox[3] - d.bbox[1]) / (y1 - y0);
  }

  // ---- maze ----
  function makeMaze(N, seed) {
    const r = Duck.rng(seed);
    const open = new Set();                 // "a|b" for an open passage between cells a and b (a < b)
    const id = (x, y) => y * N + x;
    const link = (a, b) => open.add(a < b ? `${a}|${b}` : `${b}|${a}`);
    const seen = new Uint8Array(N * N), parent = new Int32Array(N * N).fill(-1);
    const stack = [0]; seen[0] = 1;
    while (stack.length) {
      const c = stack[stack.length - 1], x = c % N, y = (c / N) | 0;
      const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [x + dx, y + dy])
        .filter(([a, b]) => a >= 0 && b >= 0 && a < N && b < N && !seen[id(a, b)]);
      if (!nb.length) { stack.pop(); continue; }
      const [a, b] = nb[Math.floor(r() * nb.length)], n = id(a, b);
      link(c, n); seen[n] = 1; parent[n] = c; stack.push(n);
    }
    // children lists of the DFS tree (rooted at the start cell 0)
    const kids = Array.from({ length: N * N }, () => []);
    for (let c = 1; c < N * N; c++) kids[parent[c]].push(c);
    // solved path: walk up from the exit
    const sol = [];
    for (let c = N - 1; c !== -1; c = parent[c]) sol.push(c);   // exit: cell (N-1, 0), the right corner
    sol.reverse();
    const onSol = new Set(sol);
    // walk: the solved path, with short peeks into side branches (in and back out)
    const walk = [0];
    let budget = 14;
    sol.forEach((c, i) => {
      if (i > 0) walk.push(c);
      if (i === sol.length - 1) return;
      for (const k of kids[c]) {
        if (onSol.has(k) || budget <= 0 || r() > 0.3) continue;
        const branch = [k];
        while (branch.length < 3 && kids[branch[branch.length - 1]].length && r() < .75) branch.push(kids[branch[branch.length - 1]][0]);
        budget -= branch.length;
        walk.push(...branch, ...branch.slice(0, -1).reverse(), c);
      }
    });
    return { N, M: 2 * N + 1, open, walk };
  }

  // Block grid (M x M): true = hedge. Cell (x, y) is block (2x+1, 2y+1); the entrance is cut in the -x border.
  function blocks(mz) {
    const { N, M, open } = mz;
    const wall = Array.from({ length: M }, () => new Array(M).fill(true));
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      wall[2 * x + 1][2 * y + 1] = false;
      const c = y * N + x;
      if (x + 1 < N && open.has(`${c}|${c + 1}`)) wall[2 * x + 2][2 * y + 1] = false;
      if (y + 1 < N && open.has(`${c}|${c + N}`)) wall[2 * x + 1][2 * y + 2] = false;
    }
    wall[0][1] = false;
    wall[M - 1][1] = false;       // exit gap in the right border
    return wall;
  }

  // ---- rounds: maze, timing ----
  function round(k) {
    while (st.rounds.length <= k) {
      const i = st.rounds.length;
      const prev = st.rounds[i - 1];
      const mz = makeMaze(SIZES[i % SIZES.length], i * 131 + 17);
      const steps = mz.walk.length - 1;
      const sd = Math.min(0.36, 19 / steps);
      const start = prev ? prev.start + prev.len : 0;
      const pick = st.plan[i % st.plan.length];
      st.rounds.push({ mz, sd, start, len: RISE + 0.4 + steps * sd + END, theme: pick.theme, name: pick.duck });
    }
    return st.rounds[k];
  }

  // ---- drawing helpers (block coordinates i along x = down-right, j along y = down-left) ----
  const P = (i, j, z) => [st.ox + (i - j) * st.b * 0.866, st.oy + (i + j) * st.b * 0.5 - z * st.b];
  const pts = (...ps) => "M" + ps.map((p) => { const [a, c] = P(...p); return `${a.toFixed(1)} ${c.toFixed(1)}`; }).join("L") + "Z";

  // Three paths for one diagonal of hedge blocks at height h (0..HEDGE).
  function diagPaths(d, h) {
    const { wall, M } = st;
    let top = "", left = "", right = "";
    if (h > 0.001) for (let i = Math.max(0, d - M + 1); i <= Math.min(d, M - 1); i++) {
      const j = d - i;
      if (!wall[i][j]) continue;
      top += pts([i, j, h], [i + 1, j, h], [i + 1, j + 1, h], [i, j + 1, h]);
      if (!(j + 1 < M && wall[i][j + 1])) left += pts([i, j + 1, h], [i + 1, j + 1, h], [i + 1, j + 1, 0], [i, j + 1, 0]);
      if (!(i + 1 < M && wall[i + 1][j])) right += pts([i + 1, j, h], [i + 1, j + 1, h], [i + 1, j + 1, 0], [i + 1, j, 0]);
    }
    return [left, right, top];
  }

  function build(rd) {
    const { W, H } = st, mz = rd.mz, M = mz.M;
    COL = THEMES[rd.theme];
    st.bg.setAttribute("fill", COL.bg); st.dot.setAttribute("fill", COL.dot);
    st.M = M; st.wall = blocks(mz);
    st.b = Math.min(W * 0.84 / (1.732 * M), H * 0.86 / (M + 0.8));
    st.ox = W / 2; st.oy = H / 2 - (M * st.b * 0.5) + st.b * 0.55;
    const T = 0.45;   // plinth thickness
    let floor = `<path d="${pts([0, M, 0], [M, M, 0], [M, M, -T], [0, M, -T])}" fill="${COL.plinthL}"/>` +
      `<path d="${pts([M, 0, 0], [M, M, 0], [M, M, -T], [M, 0, -T])}" fill="${COL.plinthR}"/>` +
      `<path d="${pts([0, 0, 0], [M, 0, 0], [M, M, 0], [0, M, 0])}" fill="${COL.floor}"/>`;
    let tiles = "";
    const g = 0.07;
    for (let i = 0; i < M; i++) for (let j = 0; j < M; j++) if (!st.wall[i][j]) tiles += pts([i + g, j + g, 0], [i + 1 - g, j + g, 0], [i + 1 - g, j + 1 - g, 0], [i + g, j + 1 - g, 0]);
    floor += `<path d="${tiles}" fill="${COL.tile}"/>`;
    // start mat and exit pond
    floor += `<path d="${pts([1.18, 1.18, 0], [1.82, 1.18, 0], [1.82, 1.82, 0], [1.18, 1.82, 0])}" fill="${COL.start}"/>`;
    // goal (pond, ice hole, fountain, glow tile): the exit cell and the gap in the right border
    const e0 = M - 2, [px, py] = P(e0 + 1, 1.5, 0), [gOut, gIn, gRing] = COL.goal;
    floor += `<path d="${pts([e0 + .06, 1.06, 0], [M + .25, 1.06, 0], [M + .25, 1.94, 0], [e0 + .06, 1.94, 0])}" fill="${gOut}"/>` +
      `<path d="${pts([e0 + .3, 1.26, 0], [M, 1.26, 0], [M, 1.74, 0], [e0 + .3, 1.74, 0])}" fill="${gIn}"/>` +
      `<g transform="translate(${px.toFixed(1)},${py.toFixed(1)})"><ellipse class="rip" rx="${(st.b * .6).toFixed(1)}" ry="${(st.b * .6 * Duck.ISO).toFixed(1)}" fill="none" stroke="${gRing}" stroke-width="${Math.max(1.2, st.b * .05).toFixed(1)}"/></g>`;
    if (COL.fountain) {   // a small stone basin rim with a water jet
      const jw = st.b * .09, jh = st.b * 1.1;
      floor += `<path d="M${(px - jw).toFixed(1)} ${py.toFixed(1)}L${(px - jw * .4).toFixed(1)} ${(py - jh).toFixed(1)}L${(px + jw * .4).toFixed(1)} ${(py - jh).toFixed(1)}L${(px + jw).toFixed(1)} ${py.toFixed(1)}Z" fill="#cfeeff"/>` +
        `<ellipse cx="${px.toFixed(1)}" cy="${(py - jh).toFixed(1)}" rx="${(st.b * .28).toFixed(1)}" ry="${(st.b * .12).toFixed(1)}" fill="#ffffff"/>`;
    }
    let diags = "";
    for (let d = 0; d <= 2 * M - 2; d++) diags += `<g><path fill="${COL.left}"/><path fill="${COL.right}"/><path fill="${COL.top}"/></g>`;
    st.world.innerHTML = floor + `<g class="hedges">${diags}</g>`;
    st.rip = st.world.querySelector(".rip");
    st.hedges = st.world.querySelector(".hedges");
    st.diags = [...st.hedges.children].map((n) => ({ n, paths: [...n.children], h: -1 }));
    st.duck = document.createElementNS("http://www.w3.org/2000/svg", "g");
    st.duck.innerHTML = `<g>${Duck.svg(rd.name)}</g>`;
    st.name = rd.name; st.dh = duckScale(rd.name, st.b * 2.2);
    st.duckIn = st.duck.firstChild;
    st.duckDiag = null; st.duckTr = null; st.duckOp = null;
  }

  // Duck position at time u into the walk: block coordinates (centre), hop height, facing flip.
  function duckAt(rd, u) {
    const N = rd.mz.N, w = rd.mz.walk;
    const cellXY = (c) => [2 * (c % N) + 1.5, 2 * ((c / N) | 0) + 1.5];
    const s = (u - RISE - 0.4) / rd.sd;
    if (s <= 0) return { i: 1.5, j: 1.5, hop: 0, flip: false };
    const k = Math.min(Math.floor(s), w.length - 1);
    if (k >= w.length - 1) return { i: cellXY(w[w.length - 1])[0], j: cellXY(w[w.length - 1])[1], hop: 0, flip: false, done: s - (w.length - 1) };
    const p = s - k, [a0, b0] = cellXY(w[k]), [a1, b1] = cellXY(w[k + 1]);
    const q = Duck.ease.inOut(Duck.clamp(p / 0.85));
    return { i: Duck.lerp(a0, a1, q), j: Duck.lerp(b0, b1, q), hop: Math.sin(Math.PI * Duck.clamp(p / 0.85)) * 0.45, flip: a1 < a0 || b1 > b0 };
  }

  Saver.mode("duck-maze", {
    set: "classic", title: "Duck Maze", seconds: 50,
    setup(stage, W, H) {
      const dots = `<pattern id="mzd" width="${Math.round(H / 30)}" height="${Math.round(H / 30)}" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.4" fill="#25292f"/></pattern>`;
      stage.innerHTML = `<defs>${dots}</defs><rect id="mzbg" width="${W}" height="${H}" fill="${Duck.C.graphite}"/><rect width="${W}" height="${H}" fill="url(#mzd)"/><g id="mzw"></g>`;
      st = { W, H, world: stage.querySelector("#mzw"), bg: stage.querySelector("#mzbg"), dot: stage.querySelector("#mzd circle"),
             rounds: [], cur: -1, plan: duckPlan() };
    },
    draw(t) {
      let k = 0;
      while (round(k).start + round(k).len <= t) k++;
      const rd = round(k), u = t - rd.start;
      if (st.cur !== k) { build(rd); st.cur = k; }
      const { b, M } = st;
      const walkEnd = RISE + 0.4 + (rd.mz.walk.length - 1) * rd.sd;

      // slow camera drift
      const drift = `translate(${(Math.sin(t * .045) * st.W * .02).toFixed(1)},${(Math.sin(t * .033 + 1) * st.H * .015).toFixed(1)})`;
      if (drift !== st.drift) { st.world.setAttribute("transform", drift); st.drift = drift; }

      // hedges: rise back to front at the start, sink front to back at the end
      const nd = st.diags.length;
      st.diags.forEach((D, d) => {
        const up = Duck.ease.out(Duck.span(u, d / nd * 1.1, d / nd * 1.1 + .55));
        const dn = Duck.ease.in(Duck.span(u, walkEnd + 1.1 + (nd - d) / nd * .7, walkEnd + 1.1 + (nd - d) / nd * .7 + .5));
        const h = Math.round(HEDGE * up * (1 - dn) * 40) / 40;
        if (h !== D.h) { diagPaths(d, h).forEach((s, i) => D.paths[i].setAttribute("d", s || "M0 0")); D.h = h; }
      });

      // duck: drops in, hops along, does two happy hops on the pond, fades as the hedges sink
      const p = duckAt(rd, u);
      let lift = p.hop;
      if (u < RISE + .4) lift = (1 - Duck.ease.bounce(Duck.span(u, 1.0, RISE + .3))) * 9;
      if (p.done !== undefined) lift = Math.abs(Math.sin(Math.PI * Duck.span(u, walkEnd + .1, walkEnd + 1.1) * 2)) * .7;
      const [x, y] = P(p.i, p.j, lift);
      const tr = Duck.transform(st.name, x, y + b * 0.15, st.dh, { anchor: "ground", flip: p.flip });   // flag ducks never flip
      if (tr !== st.duckTr) { st.duckIn.setAttribute("transform", tr); st.duckTr = tr; }
      const op = (Duck.span(u, 1.0, 1.15) * (1 - Duck.span(u, walkEnd + 1.2, walkEnd + 1.7))).toFixed(2);
      if (op !== st.duckOp) { st.duck.setAttribute("opacity", op); st.duckOp = op; }
      // depth: after the hedge diagonal of the block the duck stands on
      const dg = Duck.clamp(Math.floor(p.i) + Math.floor(p.j), 0, 2 * M - 2);
      if (dg !== st.duckDiag) { st.hedges.insertBefore(st.duck, st.diags[dg + 1] ? st.diags[dg + 1].n : null); st.duckDiag = dg; }

      // pond ripple
      const rp = (t * .6) % 1;
      st.rip.setAttribute("transform", `scale(${(.35 + rp * .75).toFixed(2)})`);
      st.rip.setAttribute("opacity", (1 - rp).toFixed(2));
    },
  });
})();
