// 5. Bounce: one duck drifts at constant speed and reflects off the screen edges.
// Each wall hit switches to the next colour variant; a near-corner hit pops a QUACK.
// Position is a closed-form triangle wave of t, so any frame can be computed directly.
(() => {
  const TX = 4.0, TY = 2.9;     // seconds to cross the screen on each axis
  const AX = .2, AY = 1.0;     // phase offsets (seconds)
  const WIN = .28;              // corner window: both hits within this many seconds
  const QUACK = 1.3;            // seconds the QUACK stays
  let st;

  const tri = (u) => { const f = u - 2 * Math.floor(u / 2); return f < 1 ? f : 2 - f; };

  Saver.mode("bounce", {
    title: "Bounce", seconds: 40,
    setup(stage, W, H) {
      const h = H * .22, d = Duck.get("duck");
      const w = h * (d.bbox[2] - d.bbox[0]) / (d.bbox[3] - d.bbox[1]);
      const sp = Math.round(H / 28), fs = Math.max(14, H * .018);
      const dots = `<pattern id="bnd" width="${sp}" height="${sp}" patternUnits="userSpaceOnUse"><circle cx="${sp / 2}" cy="${sp / 2}" r="1.3" fill="#1f2630"/></pattern>`;
      stage.innerHTML = `<defs>${dots}<radialGradient id="bnglow"><stop offset="0" stop-color="#fff" stop-opacity=".09"/><stop offset=".6" stop-color="#fff" stop-opacity=".04"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>` +
        `<rect width="${W}" height="${H}" fill="${Duck.C.ink}"/><rect width="${W}" height="${H}" fill="url(#bnd)"/>` +
        `<g id="bnq" opacity="0"></g><ellipse id="bnh" rx="${w * .62}" ry="${h * .6}" fill="url(#bnglow)"/>` +
        `<g id="bnk"></g>` +
        Duck.text(H * .04, H - H * .04, "", fs, "#4d5562", { spacing: 4, extra: 'id="bnc"' });
      const colours = ["duck", ...Duck.group("Colour").filter((n) => !Duck.get(n).flag)];
      st = { W, H, fs, h, w, colours, built: null, k: stage.querySelector("#bnk"), halo: stage.querySelector("#bnh"),
        q: stage.querySelector("#bnq"), cap: stage.querySelector("#bnc"), qBuilt: null };
    },
    draw(t) {
      const { W, H, h, w } = st;
      const ux = (t + AX) / TX, uy = (t + AY) / TY;
      const cx = w / 2 + (W - w) * tri(ux), cy = h / 2 + (H - h) * tri(uy);
      const kx = Math.floor(ux), ky = Math.floor(uy);
      const hits = (kx - Math.floor(AX / TX)) + (ky - Math.floor(AY / TY));
      const name = st.colours[hits % st.colours.length];
      const left = kx % 2 === 1;
      if (st.built !== name) { st.k.innerHTML = `<g>${Duck.svg(name)}</g>`; st.built = name; }
      // small squash right after a hit
      const since = Math.min(t + AX - kx * TX, t + AY - ky * TY);
      const sq = 1 - .08 * Math.exp(-since * 14) * (since >= 0 ? 1 : 0);
      st.k.firstChild.setAttribute("transform", Duck.transform(name, cx, cy, h * sq, { flip: left }));
      st.halo.setAttribute("cx", cx.toFixed(1)); st.halo.setAttribute("cy", cy.toFixed(1));

      // corners: the last x hit and the last y hit are close in time
      const tx = kx * TX - AX, ty = ky * TY - AY;
      const tc = Math.max(tx, ty), age = t - tc;
      const corner = Math.abs(tx - ty) < WIN && tc > 0 && age < QUACK;
      if (corner) {
        const cxW = tri(kx) > .5 ? W : 0, cyW = tri(ky) > .5 ? H : 0; // which corner
        const key = `${cxW},${cyW}`;
        if (st.qBuilt !== key) {
          const qx = cxW ? W - h * .95 : h * .95, qy = cyW ? H - h * 2.3 : h * 2.3;
          const ang = (cxW ? -1 : 1) * (cyW ? 1 : -1) * 8;
          const rays = Array.from({ length: 12 }, (_, i) => {
            const a = i * Math.PI / 6, r0 = h * .55, r1 = h * .8;
            return `M${(Math.cos(a) * r0).toFixed(1)} ${(Math.sin(a) * r0 * .6).toFixed(1)}L${(Math.cos(a) * r1).toFixed(1)} ${(Math.sin(a) * r1 * .6).toFixed(1)}`;
          }).join("");
          st.q.innerHTML = `<g transform="translate(${qx},${qy}) rotate(${ang})"><g class="s">` +
            `<path d="${rays}" stroke="${Duck.C.yellow}" stroke-width="${h * .03}" stroke-linecap="round"/>` +
            Duck.text(0, h * .1, "QUACK!", h * .3, "#f4f1ea", { anchor: "middle", weight: 800, spacing: 2 }) + `</g></g>`;
          st.qBuilt = key;
        }
        const s = Duck.ease.back(Duck.span(age, 0, .3));
        st.q.querySelector(".s").setAttribute("transform", `scale(${s.toFixed(3)})`);
        st.q.setAttribute("opacity", (1 - Duck.span(age, QUACK - .3, QUACK)).toFixed(2));
      } else st.q.setAttribute("opacity", 0);

      // corner count since the start (x hits are few, so a short loop is fine)
      let corners = 0;
      for (let k = Math.floor(AX / TX) + 1; k * TX - AX <= t; k++) {
        const th = k * TX - AX, j = Math.round((th + AY) / TY);
        if (Math.abs(j * TY - AY - th) < WIN && j * TY - AY > 0 && j * TY - AY <= t) corners++;
      }
      st.cap.textContent = `${name.toUpperCase()} · HITS ${String(hits).padStart(3, "0")} · CORNERS ${corners}`;
      st.cap.setAttribute("font-size", Duck.fit(st.cap.textContent, st.fs, st.W - st.H * .08, 4));
    },
  });
})();
