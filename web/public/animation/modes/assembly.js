// 1. Assembly loop: exploded parts fly in and click into a duck, it quacks, holds, then explodes.
// Each cycle uses the next kit variant (colours, expressions, props, jobs, places, seasons).
// Body parts start from the kit's exploded drawing; props (hats, flags, tools …) start further out
// along the line from the body centre and land last.
(() => {
  const CORE = ["foot_r", "foot_l", "body", "tail", "head", "beak", "eye_l", "eye_r"];
  const ORDER = ["foot_l", "foot_r", "body", "tail", "head", "beak", "eye_l", "eye_r"]; // arrival order
  const P = 11; // seconds per cycle
  let st;

  const centre = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  const byId = (d, id) => d.groups.find((g) => g.id === id);

  // Variants that have every core part; colours now and then between the prop ducks.
  function pickList() {
    const ok = (n) => { const d = Duck.get(n); return CORE.every((id) => byId(d, id)) && !d.groups.some((g) => /^water_ring/.test(g.id)); };
    const r = Duck.rng(31);
    const rest = ["Expressions", "Props", "Work", "Places", "Seasons"].flatMap((g) => Duck.group(g)).filter(ok);
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    const colours = ["station", "navy", "red", "mint"].filter(ok);
    const out = ["duck"];
    rest.forEach((n, i) => { out.push(n); if (i % 6 === 5 && colours.length) out.push(colours[(i / 6 | 0) % colours.length]); });
    return out;
  }

  // Exploded layout of one variant, in its own kit coordinates: per group an offset [dx, dy] and a start delay.
  function layout(name) {
    const V = Duck.get(name), E = Duck.get("exploded");
    const core = CORE.map((id) => byId(V, id).bbox);
    const cb = [Math.min(...core.map((b) => b[0])), Math.min(...core.map((b) => b[1])),
                Math.max(...core.map((b) => b[2])), Math.max(...core.map((b) => b[3]))];
    const bV = byId(V, "body").bbox, bE = byId(E, "body").bbox;
    const s = (bV[2] - bV[0]) / (bE[2] - bE[0]);
    const [ecx, ecy] = centre(E.bbox), [vcx, vcy] = centre(cb);
    const parts = [];
    ORDER.forEach((id, i) => {
      const [ex, ey] = centre(byId(E, id).bbox), [ax, ay] = centre(byId(V, id).bbox);
      parts.push({ id, off: [(ex - ecx) * s + vcx - ax, (ey - ecy) * s + vcy - ay], delay: .6 + i * .3 });
    });
    // props: every other group except the shadow; they fly out along the line from the core centre
    const R = (cb[3] - cb[1]) * .75;
    const props = V.groups.filter((g) => g.id !== "shadow" && !CORE.includes(g.id) && g.bbox);
    props.forEach((g, i) => {
      const [px, py] = centre(g.bbox);
      const dx = px - vcx, dy = py - vcy - (cb[3] - cb[1]) * .25;   // bias upward: props drop in from above
      const L = Math.hypot(dx, dy) || 1;
      parts.push({ id: g.id, off: [dx / L * R, dy / L * R], delay: .6 + ORDER.length * .3 + i * .22, prop: true });
    });
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of parts) {
      const b = byId(V, p.id).bbox;
      x0 = Math.min(x0, b[0] + p.off[0], b[0]); y0 = Math.min(y0, b[1] + p.off[1], b[1]);
      x1 = Math.max(x1, b[2] + p.off[0], b[2]); y1 = Math.max(y1, b[3] + p.off[1], b[3]);
    }
    return { parts, box: [x0, y0, x1, y1], cb };
  }

  Saver.mode("assembly", {
    title: "Assembly", seconds: P * 4,
    setup(stage, W, H) {
      const dots = `<pattern id="dots" width="26" height="26" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.6" fill="#2a2e35"/></pattern>`;
      stage.innerHTML = `<defs>${dots}</defs><rect width="${W}" height="${H}" fill="${Duck.C.graphite}"/>` +
        `<rect width="${W}" height="${H}" fill="url(#dots)"/><g id="asm"></g>` +
        Duck.text(W * .05, H * .92, "", Math.max(14, H * .018), "#7d828c", { spacing: 4, extra: 'id="cap"' });
      st = { W, H, fs: Math.max(14, H * .018), g: stage.querySelector("#asm"), cap: stage.querySelector("#cap"), list: pickList(), built: -1 };
    },
    draw(t) {
      const { W, H } = st;
      const cycle = Math.floor(t / P), u = t % P;
      if (st.built !== cycle) {
        const name = st.list[cycle % st.list.length];
        const L = layout(name);
        const [x0, y0, x1, y1] = L.box;
        const k = Math.min((H * .80) / (y1 - y0), (W * .80) / (x1 - x0));
        const [mx, my] = centre(L.box);
        st.base = { k, mx, my };
        // shadow first, then groups in the kit's own drawing order (keeps the layering right)
        const V = Duck.get(name);
        const ids = V.groups.map((g) => g.id).filter((id) => id !== "shadow" && L.parts.some((p) => p.id === id));
        st.g.innerHTML = `<g>` +
          `<g class="sh">${Duck.svg(name, { only: ["shadow"] })}</g>` +
          ids.map((id) => `<g data-p="${id}">${Duck.svg(name, { only: [id], shadow: "drop" })}</g>`).join("") +
          `<g class="q" opacity="0">${Duck.text(L.cb[2] + 10, L.cb[1] + 20, "QUACK!", 40, "#f2f2f2", { weight: 700 })}</g></g>`;
        st.parts = L.parts.map((p) => ({ ...p, node: st.g.querySelector(`[data-p="${p.id}"]`) }));
        st.sh = st.g.querySelector(".sh"); st.q = st.g.querySelector(".q");
        st.click = Math.min(Math.max(...st.parts.map((p) => p.delay)) + 1.0, 6.4);
        const grp = (DUCK_META[name] && DUCK_META[name].group) || "";
        st.cap.textContent = `FIG. ${cycle + 1} · ${name.toUpperCase()} · ${st.parts.length} PARTS · ${grp.toUpperCase()}`;
        st.cap.setAttribute("font-size", Duck.fit(st.cap.textContent, st.fs, st.W * .9, 4));
        st.built = cycle;
      }
      // timeline: parts arrive (staggered, props last) → click → quack → explode at 8.4 → hold
      st.parts.forEach((p, i) => {
        let a = Duck.ease.back(Duck.span(u, p.delay, p.delay + 1.0));        // 0 = exploded, 1 = assembled
        const out = Duck.ease.inOut(Duck.span(u, 8.4 + (i % 8) * .06, 9.8 + (i % 8) * .06));
        a = a * (1 - out);
        p.node.setAttribute("transform", `translate(${(p.off[0] * (1 - a)).toFixed(2)},${(p.off[1] * (1 - a)).toFixed(2)})`);
      });
      const { k, mx, my } = st.base, click = st.click;
      const pop = Math.sin(Math.PI * Duck.span(u, click, click + .4)) * .03;
      const bob = Math.sin(Math.PI * Duck.span(u, click + .5, click + 1.0)) * -10;
      st.g.firstChild.setAttribute("transform",
        `translate(${W / 2},${H * .5 + bob}) scale(${k * (1 + pop)}) translate(${-mx},${-my})`);
      st.sh.setAttribute("opacity", (Duck.span(u, click - .6, click) * (1 - Duck.span(u, 8.3, 8.7))).toFixed(2));
      st.q.setAttribute("opacity", (Duck.span(u, click + .5, click + .65) * (1 - Duck.span(u, click + 1.6, click + 2.0))).toFixed(2));
    },
  });
})();
