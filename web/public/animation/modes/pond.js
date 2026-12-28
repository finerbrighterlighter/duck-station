// 4. Pond drift: the swimming duck drifts across teal water, leaves iso ripple rings,
// dives about every 15 s and comes up somewhere else.
(() => {
  const SEG = 15;          // seconds per surface-drift-dive cycle
  const RIP = 0.9;         // seconds between wake ripples
  const LIFE = 4.6;        // ripple lifetime
  const NAME = "swimming";
    // Water cut per part, in kit pixels. Each part is an iso box; "v" is its bottom V
  // (left, front apex, right) and "z" the height of its bottom above the water plane at rest.
  // The box meets the water along its own footprint, which is the bottom V moved down by z.
  // Body bottom is 45 under water; head sits on the body top (z 120.5 - 45); beak 4.7 higher.
  const WXA = 240, WY = 311.5;                    // body waterline apex = the drift point
  const PARTS = [
    { ids: ["body"], v: [[141, 299], [240, 356.5], [337.5, 300]], z: -45, top: 120.5 },
    { ids: ["tail"], v: [[144, 146.5], [172, 162.5], [201, 146]], z: 75.5, top: 35.5 },
    { ids: ["head", "eye_l", "eye_r"], v: [[214.5, 221.5], [291, 265.5], [367, 221.5]], z: 75.5, top: 93.5 },
    { ids: ["beak"], v: [[312, 247.5], [357, 273.5], [400.5, 248]], z: 80.2, top: 18 },
  ];
  const SINK = 240;                               // kit pixels: deeper than the tallest part
  // the water line of a part at water level, as 3 points
  const cut = (p) => p.v.map(([x, y]) => [x, y + p.z]);
  function partPoly(p, above) {
    const [[x0, y0], [xa, ya], [x1, y1]] = cut(p), I = Duck.ISO, m = 3;
    const l = `${x0 - m},${(y0 - m * I).toFixed(1)}`, r = `${x1 + m},${(y1 - m * I).toFixed(1)}`;
    return above ? `${x0 - m},-600 ${x1 + m},-600 ${r} ${xa},${ya} ${l}`
                 : `${l} ${xa},${ya} ${r} ${x1 + m},1600 ${x0 - m},1600`;
  }
  // parts of the swimming duck, each clipped by its own water cut. pre: unique id prefix.
  function swimDuck(pre) {
    let defs = "", ghost = "", dry = "";
    PARTS.forEach((p, n) => {
      defs += `<clipPath id="${pre}a${n}" clipPathUnits="userSpaceOnUse"><polygon points="${partPoly(p, true)}"/></clipPath>` +
              `<clipPath id="${pre}u${n}" clipPathUnits="userSpaceOnUse"><polygon points="${partPoly(p, false)}"/></clipPath>`;
      const art = Duck.svg(NAME, { only: p.ids });
      ghost += `<g clip-path="url(#${pre}u${n})"><g class="mv">${art}</g></g>`;
      dry += `<g class="dry" clip-path="url(#${pre}a${n})"><g class="mv">${art}</g></g>`;
      const c = cut(p);                           // each water line sits just above its own part
      dry += `<path class="wl" d="M${c.map((q) => q.join(",")).join("L")}" fill="none" stroke="#dffcf8" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" opacity="0"/>`;
    });
    return { defs, body: `<g class="ghost" opacity=".22">${ghost}</g>${dry}` };
  }
  // move the parts down by dy kit pixels; show the water line of each part that crosses the surface
  function sinkDuck(g, dy, ghostOp) {
    g.querySelectorAll(".mv").forEach((m) => m.setAttribute("transform", `translate(0,${dy.toFixed(1)})`));
    g.querySelector(".ghost").setAttribute("opacity", ghostOp.toFixed(3));
    // a box whose top went under is hidden (its top face would show through the 2D clip)
    g.querySelectorAll(".dry").forEach((d, n) => d.setAttribute("visibility", dy < PARTS[n].z + PARTS[n].top ? "visible" : "hidden"));
    g.querySelectorAll(".wl").forEach((l, n) => {
      const p = PARTS[n];                         // part crosses the surface while z < dy < z + top
      const on = Duck.span(dy, p.z - 4, p.z + 2) * (1 - Duck.span(dy, p.z + p.top - 2, p.z + p.top + 4));
      l.setAttribute("opacity", (.85 * on).toFixed(2));
    });
  }
  // shared with the "tour" mode (loaded later): one swimming duck with per-part water cuts.
  // Place the parts' parent group at the waterline apex: translate(x,y) scale(k) translate(-WXA,-WY).
  window.SwimDuck = { build: swimDuck, sink: sinkDuck, WXA, WY, SINK };
  let st;

  // segment i: start point and heading, picked so the whole drift stays on screen
  function segment(i) {
    const { W, H } = st;
    const r = Duck.rng(4100 + i * 31);
    const dir = i % 2 ? -1 : 1;               // alternate: +1 drifts down-right, -1 down-left (flipped)
    const len = W * (.2 + r() * .05);
    const x0 = dir > 0 ? W * (.16 + r() * .22) : W * (.62 + r() * .22);
    const y0 = H * (.3 + r() * .12);
    return { dir, len, x0, y0 };
  }

  // duck waterline point and state at time t
  function at(t) {
    const i = Math.floor(t / SEG), u = t - i * SEG;
    const s = segment(i);
    const p = Duck.span(u, 0, SEG);
    const x = s.x0 + s.dir * s.len * p;
    const y = s.y0 + s.len * p * Duck.ISO;
    const rise = 1 - Duck.ease.out(Duck.span(u, .3, 2.2));   // 1 = fully under
    const sink = Duck.ease.in(Duck.span(u, 12.2, 13.6));
    return { i, u, x, y, dir: s.dir, under: Math.max(rise, sink) };
  }

  Saver.mode("pond", {
    title: "Pond drift", seconds: 45,
    setup(stage, W, H) {
      st = { W, H };
      const k = (H * .22) / 273;                 // visible duck (kit y 84..357) = 22% of H
      const r = Duck.rng(77);
      let glints = "";
      for (let n = 0; n < 26; n++) {
        const gx = r() * W, gy = r() * H, len = H * (.012 + r() * .03), s = r() < .5 ? 1 : -1;
        glints += `<path d="M${gx.toFixed(0)} ${gy.toFixed(0)}l${len.toFixed(1)} ${(s * len * Duck.ISO).toFixed(1)}" data-ph="${(r() * 6.28).toFixed(2)}"/>`;
      }
      const ripples = Array.from({ length: 12 }, () => `<path fill="none" stroke="#bff3ee" opacity="0"/>`).join("");
      const swim = swimDuck("pd");
      stage.innerHTML =
        `<defs><radialGradient id="pw" cx="50%" cy="38%" r="75%">` +
        `<stop offset="0" stop-color="#36b9b4"/><stop offset=".55" stop-color="#17717a"/><stop offset="1" stop-color="#0a3442"/></radialGradient>` +
        swim.defs + `</defs>` +
        `<rect width="${W}" height="${H}" fill="url(#pw)"/>` +
        `<g id="gl" stroke="#e9fffb" stroke-width="${Math.max(1.5, H * .002)}" stroke-linecap="round">${glints}</g>` +
        `<g id="rp" stroke-width="${Math.max(1.5, H * .0022)}">${ripples}</g>` +
        `<g id="dk">${swim.body}</g>` +
        Duck.text(W * .05, H * .92, "POND · DRIFT", Math.max(14, H * .018), "#9fe0da", { spacing: 4, extra: 'opacity=".55"' });
      st.k = k;
      st.dk = stage.querySelector("#dk");
      st.rp = [...stage.querySelectorAll("#rp path")];
      st.gl = [...stage.querySelectorAll("#gl path")];
    },
    draw(t) {
      const { k, H } = st;
      const d = at(t);
      // outer group puts the kit waterline apex (WXA, WY) on the drift point
      const sx = d.dir < 0 ? -k : k;
      const bob = Math.sin(t * 1.7) * 3;      // small bob in kit pixels
      st.dk.setAttribute("transform", `translate(${d.x.toFixed(1)},${d.y.toFixed(1)}) scale(${sx.toFixed(4)},${k.toFixed(4)}) translate(${-WXA},${-WY})`);
      sinkDuck(st.dk, d.under * SINK + bob, .22 * (1 - Duck.span(d.under, .25, .7)));

      // ripples: wake rings spawn on a fixed schedule at the duck's position, expand and fade
      const foot = (x, y) => [x, y - 57 * k];       // centre of the body footprint at water level
      let used = 0;
      const ring = (cx, cy, a, op) => {
        if (used >= st.rp.length) return;
        const el = st.rp[used++], b = a * Duck.ISO;
        el.setAttribute("d", `M${(cx - a).toFixed(1)} ${cy.toFixed(1)}L${cx.toFixed(1)} ${(cy - b).toFixed(1)}L${(cx + a).toFixed(1)} ${cy.toFixed(1)}L${cx.toFixed(1)} ${(cy + b).toFixed(1)}Z`);
        el.setAttribute("opacity", op.toFixed(3));
      };
      const j1 = Math.floor(t / RIP), j0 = Math.max(0, j1 - Math.ceil(LIFE / RIP));
      for (let j = j1; j >= j0; j--) {
        const ts = j * RIP, age = t - ts;
        if (age < 0 || age > LIFE) continue;
        const s = at(ts);
        if (s.under > .3) continue;                   // no wake while under water
        const [cx, cy] = foot(s.x, s.y);
        const g = age / LIFE;
        ring(cx, cy, k * (120 + 330 * Duck.ease.out(g)), .55 * (1 - g) * (1 - g));
      }
      // dive: three rings close in on the dive point
      if (d.u > 11.6) {
        const dd = at(d.i * SEG + 13.6);
        const [cx, cy] = foot(dd.x, dd.y);
        for (let n = 0; n < 3; n++) {
          const g = Duck.span(d.u, 11.6 + n * .35, 14.2 + n * .35);
          if (g <= 0 || g >= 1) continue;
          ring(cx, cy, k * (50 + 420 * (1 - Duck.ease.inOut(g))), .5 * Math.sin(Math.PI * g));
        }
      }
      // surfacing: two rings burst out at the new point
      if (d.u < 3.4) {
        const [cx, cy] = foot(d.x, d.y);
        for (let n = 0; n < 2; n++) {
          const g = Duck.span(d.u, .4 + n * .45, 3.0 + n * .45);
          if (g <= 0 || g >= 1) continue;
          ring(cx, cy, k * (80 + 380 * Duck.ease.out(g)), .6 * (1 - g));
        }
      }
      for (let n = used; n < st.rp.length; n++) st.rp[n].setAttribute("opacity", "0");

      // glints shimmer and drift slowly (no burn-in)
      st.gl.forEach((g) => {
        const ph = +g.dataset.ph;
        g.setAttribute("opacity", (.04 + .16 * Math.max(0, Math.sin(t * .6 + ph))).toFixed(3));
        g.setAttribute("transform", `translate(${(Math.sin(t * .05 + ph) * H * .03).toFixed(1)},${(Math.cos(t * .04 + ph) * H * .015).toFixed(1)})`);
      });
    },
  });
})();
