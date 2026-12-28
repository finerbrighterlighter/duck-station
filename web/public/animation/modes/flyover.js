// 8. Flyover: flying ducks cross a dusk sky down-right along the iso axis, in three depth layers.
// Spawns are deterministic per layer (slot j -> rng). Wings flap; now and then one duck quacks.
(() => {
  const NAME = "flying";
  const LAYERS = [ // far -> near
    { h: .075, speed: .045, every: 2.6, fade: .55, seed: 101, flap: 2.6 },
    { h: .15, speed: .085, every: 4.2, fade: .25, seed: 202, flap: 2.0 },
    { h: .30, speed: .17, every: 7.5, fade: 0, seed: 303, flap: 1.5 },
  ];
  const QUACK_EVERY = 4.5;
  let st;

  const TINT = [146, 60, 112];   // dusk haze colour that the far layers fade toward

  // Same maths as the former feColorMatrix filter, applied once to the colours (a live SVG filter on a
  // moving layer made Safari re-rasterise the whole layer every frame).
  function fadeHex(hex, f) {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const k = [.45, .45, .9];
    return "#" + c.map((v, i) => Math.round(Math.min(255, v * (1 - f) + f * TINT[i] * k[i])).toString(16).padStart(2, "0")).join("");
  }

  // Duck markup with the two wing groups in their own <g> so they can flap; colours faded for depth.
  function duckSvg(fade) {
    const d = Duck.get(NAME);
    const tint = (svg) => fade ? svg.replace(/#[0-9a-f]{6}/g, (h) => fadeHex(h, fade)) : svg;
    return `<g ${Duck.attrStr(d.attrs)}>` + d.groups.filter((g) => g.id !== "shadow").map((g) =>
      /^wings/.test(g.id) ? `<g data-w="${g.id}">${tint(g.svg)}</g>` : tint(g.svg)).join("") + `</g>`;
  }

  // Path of spawn j in layer L: enters at the left or top edge, travels (1, ISO) normalised.
  function flight(L, li, j, W, H) {
    const r = Duck.rng(L.seed * 7919 + j * 104729);
    const h = H * L.h * (.9 + r() * .2);
    const m = h * 1.6;                                   // off-screen margin
    // entry: a point on the left edge or the top edge, spread so the whole screen gets traffic
    const u = r();
    const cMin = -W * Duck.ISO * .9, cMax = H * .78;     // y at x=0 of the flight line
    let x0, y0;
    const c = cMin + u * (cMax - cMin);
    if (c > -m * .3) { x0 = -m; y0 = c - m * Duck.ISO; } else { x0 = (-c) / Duck.ISO - m; y0 = -m * Duck.ISO; }
    const v = W * L.speed * (.85 + r() * .3);
    const len = Math.max(Math.min(W + m - x0, (H + m - y0) / Duck.ISO), 0);
    const life = len / v + 1;
    const t0 = j * L.every + (r() - .5) * L.every * .6;
    return { li, j, h, x0, y0, v, t0, life, ph: r() * 6.283, key: li + ":" + j };
  }

  Saver.mode("flyover", {
    title: "Flyover", seconds: 40,
    setup(stage, W, H) {
      const r = Duck.rng(5);
      // 70 stars in 5 groups; each group twinkles as one (5 attribute writes per frame, not 70)
      const sg = ["", "", "", "", ""];
      for (let i = 0; i < 70; i++) {
        const x = r() * W, y = Math.pow(r(), 1.6) * H * .62, s = .8 + r() * 1.8;
        sg[i % 5] += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${s.toFixed(2)}" fill="#f4f1ea"/>`;
      }
      const stars = sg.map((g, i) => `<g data-tw="${(i * 1.26).toFixed(2)}">${g}</g>`).join("");
      const sky = `<linearGradient id="fsky" x1="0" y1="0" x2="0" y2="1">` +
        `<stop offset="0" stop-color="#050b22"/><stop offset=".45" stop-color="#0d1f55"/>` +
        `<stop offset=".78" stop-color="#3d3f78"/><stop offset=".93" stop-color="#b8687a"/><stop offset="1" stop-color="#f0a46e"/></linearGradient>`;
      // a far iso hill line at the horizon, two tones, for depth
      const hz = H * .965;
      let hill = `M0 ${H}L0 ${hz}`;
      const hr = Duck.rng(9);
      for (let x = 0; x <= W; ) {
        const w = H * (.12 + hr() * .22), top = w * Duck.ISO * (.35 + hr() * .25);  // iso-sloped ridges
        hill += `L${(x + w / 2).toFixed(1)} ${(hz - top).toFixed(1)}L${(x + w).toFixed(1)} ${hz}`;
        x += w;
      }
      hill += `L${W} ${H}Z`;
      const moonR = H * .035;
      const mask = `<mask id="fmask"><circle r="${moonR}" fill="#fff"/><circle r="${moonR}" cx="${moonR * .42}" cy="${-moonR * .22}" fill="#000"/></mask>`;
      stage.innerHTML = `<defs>${sky}${mask}</defs><rect width="${W}" height="${H}" fill="url(#fsky)"/>` +
        `<g id="fstars">${stars}</g>` +
        `<g id="fmoon"><circle r="${moonR}" fill="#f4f1ea" mask="url(#fmask)"/></g>` +
        `<g id="fl0"></g><g id="fl1"></g>` +
        `<path d="${hill}" fill="#1c1a3a"/>` +
        `<g id="fl2"></g><g id="fq" opacity="0">${Duck.text(0, 0, "quack!", Math.max(16, H * .026), Duck.C.paper, { weight: 700, anchor: "middle", spacing: 2 })}</g>`;
      st = { W, H, svgs: LAYERS.map((L) => duckSvg(L.fade)), nodes: new Map(), layers: [0, 1, 2].map((i) => stage.querySelector("#fl" + i)),
             stars: [...stage.querySelectorAll("#fstars > g")].map((c) => [c, +c.dataset.tw]),
             moon: stage.querySelector("#fmoon"), q: stage.querySelector("#fq"), cache: new Map() };
    },
    draw(t) {
      const { W, H } = st;
      // flights alive at time t, per layer
      const alive = [];
      LAYERS.forEach((L, li) => {
        const jMax = Math.floor(t / L.every) + 1;
        const jMin = jMax - Math.ceil(80 / L.every);
        for (let j = jMin; j <= jMax; j++) {
          const k = li + ":" + j;
          let f = st.cache.get(k);
          if (!f) { f = flight(L, li, j, W, H); st.cache.set(k, f); }
          if (t >= f.t0 && t <= f.t0 + f.life) alive.push(f);
        }
      });
      if (st.cache.size > 400) st.cache.clear();
      // add / remove nodes when the set changes
      const keys = new Set(alive.map((f) => f.key));
      for (const [k, n] of st.nodes) if (!keys.has(k)) { n.g.remove(); st.nodes.delete(k); }
      for (const f of alive) {
        if (st.nodes.has(f.key)) continue;
        const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
        g.innerHTML = `<g>${st.svgs[f.li]}</g>`;
        st.layers[f.li].appendChild(g);
        st.nodes.set(f.key, { g, inner: g.firstChild, w1: g.querySelector('[data-w="wings"]'), w2: g.querySelector('[data-w="wings-2"]') });
      }
      const pos = new Map();
      for (const f of alive) {
        const n = st.nodes.get(f.key), L = LAYERS[f.li];
        const s = (t - f.t0) * f.v;
        const bob = Math.sin((t * L.flap + f.ph / 6.283) * 6.283) * f.h * .04;
        const x = f.x0 + s, y = f.y0 + s * Duck.ISO + bob;
        pos.set(f.key, [x, y, f]);
        n.g.setAttribute("transform", Duck.transform(NAME, x, y, f.h));
        const w = Math.sin((t * L.flap * 1.0 + f.ph / 6.283) * 6.283);
        n.w1.setAttribute("transform", `translate(0,${(w * 16).toFixed(1)})`);
        n.w2.setAttribute("transform", `translate(0,${(w * 10).toFixed(1)})`);
      }
      // stars twinkle, moon creeps (burn-in guard)
      for (const [c, p] of st.stars) c.setAttribute("opacity", (.45 + .4 * Math.sin(t * .9 + p)).toFixed(2));
      st.moon.setAttribute("transform", `translate(${(W * (.80 + .04 * Math.sin(t / 40 * 6.283))).toFixed(1)},${(H * (.16 + .015 * Math.cos(t / 40 * 6.283))).toFixed(1)})`);
      // quack: slot q picks one mid/near duck on screen at the slot start, pops a word near its beak
      const q = Math.floor(t / QUACK_EVERY), u = t - q * QUACK_EVERY;
      let show = 0;
      if (u > .6 && u < 2.4) {
        if (st.qslot !== q) {
          const tq = q * QUACK_EVERY + .6;
          const cand = alive.filter((f) => f.li > 0 && tq >= f.t0).map((f) => {
            const s = (tq - f.t0) * f.v, x = f.x0 + s, y = f.y0 + s * Duck.ISO;
            return { f, x, y };
          }).filter((c) => c.x > W * .1 && c.x < W * .8 && c.y > H * .15 && c.y < H * .85)
            .sort((a, b) => b.f.li - a.f.li || (a.f.key < b.f.key ? -1 : 1));
          const top = cand.length ? cand[0].f.li : 0;
          cand.splice(0, cand.length, ...cand.filter((c) => c.f.li === top)); // nearest layer only: never a hidden duck
          st.qslot = q;
          st.qf = cand.length ? cand[Math.floor(Duck.rng(q * 31 + 7)() * cand.length)].f : null;
        }
        const p = st.qf && pos.get(st.qf.key);
        if (p) {
          const [x, y, f] = p;
          const pop = Duck.ease.back(Duck.span(u, .6, .85));
          show = Duck.span(u, .6, .7) * (1 - Duck.span(u, 1.9, 2.4));
          const k = .6 + .4 * pop * (f.li === 2 ? 1.4 : 1);
          st.q.setAttribute("transform", `translate(${(x + f.h * .62).toFixed(1)},${(y - f.h * .62 - u * 10).toFixed(1)}) scale(${k.toFixed(3)})`);
        }
      }
      st.q.setAttribute("opacity", show.toFixed(2));
    },
  });
})();
