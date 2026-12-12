// Classic homage: Duck Bubbles. Glassy soap bubbles drift and bounce off the screen edges,
// each with a small kit duck floating inside. Bubbles are built once; each frame only moves them.
(() => {
  const N = 12;
  let st;

  // Triangle wave on [0, 1] with period 2: a closed-form bounce between two walls.
  const tri = (x) => { const m = ((x % 2) + 2) % 2; return m < 1 ? m : 2 - m; };

  // Three rim tints, so neighbouring bubbles do not look identical.
  const RIMS = [
    ["#7ff3ff", "#ff7ad9", "#ffe066"],
    ["#ff8fd0", "#8fe9ff", "#fff3a0"],
    ["#ffe27a", "#9a8cff", "#7fffd4"],
  ];

  function defs() {
    let s = "";
    RIMS.forEach(([a, b, c], i) => {
      s += `<radialGradient id="bb${i}" cx=".5" cy=".5" r=".5">` +
        `<stop offset="0" stop-color="#fff" stop-opacity="0"/>` +
        `<stop offset=".62" stop-color="#fff" stop-opacity=".02"/>` +
        `<stop offset=".78" stop-color="${a}" stop-opacity=".16"/>` +
        `<stop offset=".88" stop-color="${b}" stop-opacity=".34"/>` +
        `<stop offset=".95" stop-color="${c}" stop-opacity=".5"/>` +
        `<stop offset="1" stop-color="#fff" stop-opacity=".75"/></radialGradient>`;
    });
    // soft tint on the lower-right inside, as if light passes through the film
    s += `<radialGradient id="bbt" cx=".68" cy=".72" r=".45"><stop offset="0" stop-color="#8fe9ff" stop-opacity=".14"/>` +
      `<stop offset="1" stop-color="#8fe9ff" stop-opacity="0"/></radialGradient>`;
    s += `<radialGradient id="bbh" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff" stop-opacity=".9"/>` +
      `<stop offset=".5" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>`;
    s += `<linearGradient id="bbg" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="${Duck.C.graphite}"/>` +
      `<stop offset=".55" stop-color="#0c1a3c"/><stop offset="1" stop-color="${Duck.C.navy}"/></linearGradient>`;
    s += `<radialGradient id="bbv" cx=".5" cy=".45" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/>` +
      `<stop offset="1" stop-color="#000" stop-opacity=".45"/></radialGradient>`;
    return `<defs>${s}</defs>`;
  }

  function pickDucks(r) {
    const pool = ["duck", "flying", "swimming", "sleep", "happy", "love", "sunglasses", "party-hat",
      "headphones", "crown", "scarf", "mint", "pink", "mallard", "gold", "wink", "beanie", "surprised", "dizzy", "coffee"]
      .filter((n) => DUCKS[n] && !DUCKS[n].flag);
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    return pool;
  }

  Saver.mode("duck-bubbles", {
    set: "classic", title: "Duck Bubbles", seconds: 40,
    setup(stage, W, H) {
      const r = Duck.rng(777);
      const ducks = pickDucks(r);
      const bubbles = [];
      let html = defs() + `<rect width="${W}" height="${H}" fill="url(#bbg)"/><rect width="${W}" height="${H}" fill="url(#bbv)"/>`;
      for (let i = 0; i < N; i++) {
        const R = H * (.055 + Math.pow(r(), 1.4) * .095);
        const sp = H * (.05 + r() * .06) / R;                      // small bubbles move a bit faster
        const ang = r() * Math.PI * 2;
        const b = {
          R,
          // start spread on a 4 x 3 grid; 2 - u gives the same spot with the direction reversed
          x0: ((i % 4) + .2 + r() * .6) / 4, y0: (((i / 4) | 0) % 3 + .2 + r() * .6) / 3,
          vx: Math.cos(ang) * sp * R / (W - 2 * R), vy: Math.sin(ang) * sp * R / (H - 2 * R),
          wob: r() * 6.28, wf: .5 + r() * .6,
          rot0: r() * 360, rotA: 10 + r() * 18, rotF: .25 + r() * .35, bobF: .4 + r() * .4, ph: r() * 6.28,
        };
        if (r() < .5) b.x0 = 2 - b.x0;
        if (r() < .5) b.y0 = 2 - b.y0;
        const name = ducks[i % ducks.length];
        const dh = R * 1.05;
        html += `<g class="bb">` +
          `<g>${Duck.place(name, 0, 0, dh, { shadow: "drop", flip: r() < .5 })}</g>` +
          `<circle r="${R.toFixed(1)}" fill="url(#bbt)"/>` +
          `<circle r="${R.toFixed(1)}" fill="url(#bb${i % RIMS.length})"/>` +
          `<ellipse cx="${(-R * .38).toFixed(1)}" cy="${(-R * .48).toFixed(1)}" rx="${(R * .3).toFixed(1)}" ry="${(R * .17).toFixed(1)}" ` +
          `transform="rotate(-35 ${(-R * .38).toFixed(1)} ${(-R * .48).toFixed(1)})" fill="url(#bbh)"/>` +
          `<circle cx="${(R * .5).toFixed(1)}" cy="${(R * .52).toFixed(1)}" r="${(R * .06).toFixed(1)}" fill="#fff" fill-opacity=".35"/>` +
          `</g>`;
        bubbles.push(b);
      }
      stage.innerHTML = html;
      stage.querySelectorAll(".bb").forEach((node, i) => { bubbles[i].node = node; bubbles[i].duck = node.firstChild; });
      st = { W, H, bubbles };
    },
    draw(t) {
      const { W, H } = st;
      for (const b of st.bubbles) {
        const { R } = b;
        // a slow wobble on top of the straight bounce makes the paths feel floaty
        const x = R + tri(b.x0 + b.vx * t) * (W - 2 * R) + Math.sin(t * b.wf + b.wob) * R * .15;
        const y = R + tri(b.y0 + b.vy * t) * (H - 2 * R) + Math.cos(t * b.wf * .8 + b.wob) * R * .15;
        const sq = 1 + Math.sin(t * 1.7 + b.ph) * .015;             // the film breathes a little
        const tr = `translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${sq.toFixed(3)},${(2 - sq).toFixed(3)})`;
        if (tr !== b.tr) { b.node.setAttribute("transform", tr); b.tr = tr; }
        const rot = b.rot0 + Math.sin(t * b.rotF + b.ph) * b.rotA + t * 4;
        const bob = Math.sin(t * b.bobF + b.ph) * R * .08;
        const dt = `translate(0,${bob.toFixed(1)}) rotate(${(rot % 360).toFixed(1)})`;
        if (dt !== b.dt) { b.duck.setAttribute("transform", dt); b.dt = dt; }
      }
    },
  });
})();
