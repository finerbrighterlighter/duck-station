// 11. Slow tour: one wide iso world (pond, stepping stones with three flag ducks, a snowy island
// under an aurora, a tiled square with Work ducks). A camera pans along it in a closed loop.
(() => {
  const LOOP = 60;
  const I = Duck.ISO;
  let st;

  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const mix = (a, b, p) => "#" + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * p).toString(16).padStart(2, "0")).join("");
  const f1 = (v) => v.toFixed(1);

  // iso block: top rhombus at (cx, cy) with half-width a, side faces th deep
  function block(cx, cy, a, th, top, left, right, attrs = {}) {
    const b = a * I;
    return `<path d="M${f1(cx - a)} ${f1(cy)}L${f1(cx)} ${f1(cy + b)}L${f1(cx)} ${f1(cy + b + th)}L${f1(cx - a)} ${f1(cy + th)}Z" fill="${left}"/>` +
           `<path d="M${f1(cx + a)} ${f1(cy)}L${f1(cx)} ${f1(cy + b)}L${f1(cx)} ${f1(cy + b + th)}L${f1(cx + a)} ${f1(cy + th)}Z" fill="${right}"/>` +
           Duck.diamond(cx, cy, a, { fill: top, ...attrs });
  }
  // iso pyramid pine with a snow cap; (x, y) = base front corner area centre
  function pine(x, y, h, w) {
    const ap = [x, y - h], L = [x - w, y], F = [x, y + w * I], R = [x + w, y];
    const P = (pts, fill) => `<path d="M${pts.map((p) => p.map(f1).join(" ")).join("L")}Z" fill="${fill}"/>`;
    const s = .38, cap = (p) => [ap[0] + (p[0] - ap[0]) * s, ap[1] + (p[1] - ap[1]) * s];
    return `<rect x="${f1(x - w * .12)}" y="${f1(y)}" width="${f1(w * .24)}" height="${f1(h * .14)}" fill="#5a4636"/>` +
           P([ap, L, F], "#1f5a4a") + P([ap, F, R], "#2f7a62") + P([ap, cap(L), cap(F)], "#e8eef7") + P([ap, cap(F), cap(R)], "#ffffff");
  }

  Saver.mode("tour", {
    title: "Slow tour", seconds: LOOP, portrait: "fit",
    setup(stage, W, H) {
      const WW = W * 3, WH = H * 1.15, HY = WH * .24;
      const r = Duck.rng(2024);
      // layout from the right end so the square always fits
      const sqA = H * .38, sqX = WW - sqA - W * .04, sqY = WH * .62;
      const snA = H * .44, snX = sqX - sqA - W * .08 - snA, snY = WH * .63;
      const stEnd = snX - snA - W * .07, stStart = WW * .27;
      const pdX = WW * .16, pdY = WH * .64;
      let s = "";
      // sky: day on the left, dusk in the middle, night over the snow and the square
      const sky = [[0, "#bfe7ee"], [.3, "#a6d6e6"], [(stEnd / WW) - .05, "#f0b892"], [snX / WW - .06, "#2e3672"], [snX / WW, "#111a46"], [1, "#0c1438"]];
      const defs = `<linearGradient id="tsky" x1="0" x2="${WW}" y1="0" y2="0" gradientUnits="userSpaceOnUse">` +
        sky.map(([o, c]) => `<stop offset="${o.toFixed(3)}" stop-color="${c}"/>`).join("") + `</linearGradient>` +
        `<linearGradient id="twat" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#2fb1ad"/><stop offset="1" stop-color="#0d5562"/></linearGradient>` +
        `<linearGradient id="tdark" x1="0" x2="${WW}" y1="0" y2="0" gradientUnits="userSpaceOnUse">` +
        `<stop offset="${((stEnd / WW) - .04).toFixed(3)}" stop-color="#0a1238" stop-opacity="0"/><stop offset="${(snX / WW).toFixed(3)}" stop-color="#0a1238" stop-opacity=".55"/>` +
        `<stop offset="1" stop-color="#0a1238" stop-opacity=".6"/></linearGradient>` +
        `<linearGradient id="taur" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#6af2b5" stop-opacity="0"/>` +
        `<stop offset=".6" stop-color="#6af2b5" stop-opacity=".55"/><stop offset="1" stop-color="#3ad0c8" stop-opacity="0"/></linearGradient>`;
      s += `<rect width="${WW}" height="${HY + 2}" fill="url(#tsky)"/>`;
      // stars over the night side
      for (let n = 0; n < 90; n++) {
        const x = snX - snA - W * .2 + r() * (WW - snX + snA + W * .2), y = r() * HY * .95;
        s += `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(H * (.001 + r() * .0016))}" fill="#f4f1ea" opacity="${(.3 + r() * .6).toFixed(2)}"/>`;
      }
      // aurora: two soft wavy bands over the snow island
      const band = (y0, hgt, amp, ph) => {
        const x0 = snX - snA * 1.6, x1 = snX + snA * 1.6, n = 16;
        let top = "", bot = "";
        for (let i = 0; i <= n; i++) {
          const x = x0 + (x1 - x0) * i / n, w = Math.sin(i * .45 + ph) * amp, taper = Math.sin(Math.PI * i / n);
          top += `${i ? "L" : "M"}${f1(x)} ${f1(y0 + w)}`;
          bot = `L${f1(x)} ${f1(y0 + w + hgt * taper * (.6 + .4 * Math.sin(i * .65 + ph)))}` + bot;
        }
        return `<path d="${top}${bot.replace(/^L/, "L")}Z" fill="url(#taur)"/>`;
      };
      s += `<g id="taurora" opacity=".7">${band(HY * .12, HY * .45, HY * .12, 0)}${band(HY * .3, HY * .35, HY * .1, 2)}</g>`;
      // distant iso hills on the horizon, coloured by the sky above them
      let hx = -H * .1;
      while (hx < WW) {
        const hh = H * (.025 + r() * .07), w = hh / I;
        const p = hx / WW;
        const c = p < .55 ? mix("#7fb9b2", "#8b8fb0", p / .55) : mix("#3b4777", "#c8d3ea", Math.min(1, (p - .55) * 4));
        const c2 = p < .55 ? mix("#6aa59f", "#767a9b", p / .55) : mix("#2e3963", "#a9b6d0", Math.min(1, (p - .55) * 4));
        s += `<path d="M${f1(hx)} ${f1(HY)}L${f1(hx + w)} ${f1(HY - hh)}L${f1(hx + w)} ${f1(HY)}Z" fill="${c}"/>` +
             `<path d="M${f1(hx + w)} ${f1(HY - hh)}L${f1(hx + 2 * w)} ${f1(HY)}L${f1(hx + w)} ${f1(HY)}Z" fill="${c2}"/>`;
        hx += w * (1.1 + r() * 1.2);
      }
      // water and the night shade
      s += `<rect y="${f1(HY)}" width="${WW}" height="${f1(WH - HY)}" fill="url(#twat)"/>`;
      s += `<rect width="${WW}" height="${WH}" fill="url(#tdark)"/>`;
      // glints
      for (let n = 0; n < 60; n++) {
        const x = r() * WW, y = HY + H * .03 + r() * (WH - HY), len = H * (.01 + r() * .025), sg = r() < .5 ? 1 : -1;
        s += `<path d="M${f1(x)} ${f1(y)}l${f1(len)} ${f1(sg * len * I)}" stroke="#e9fffb" stroke-width="${Math.max(1.5, H * .002)}" opacity="${(.08 + r() * .12).toFixed(2)}" stroke-linecap="round"/>`;
      }

      // pond: sandy bank with reeds, lily pads, the swimming duck and its ripples
      const bkX = WW * .045, bkY = WH * .44, bkA = H * .16;
      s += block(bkX, bkY, bkA, H * .03, "#e8d9a8", "#cdb97f", "#b29d63");
      for (let n = 0; n < 9; n++) {
        const x = bkX - bkA * .5 + r() * bkA, y = bkY - bkA * I * .3 + r() * bkA * I * .6, h = H * (.05 + r() * .05);
        s += `<rect x="${f1(x)}" y="${f1(y - h)}" width="${f1(H * .006)}" height="${f1(h)}" fill="${r() < .5 ? "#3f7d3a" : "#2f6430"}"/>` +
             `<rect x="${f1(x - H * .002)}" y="${f1(y - h - H * .02)}" width="${f1(H * .01)}" height="${f1(H * .024)}" fill="#7a4a2a"/>`;
      }
      for (let n = 0; n < 9; n++) {
        const ang = r() * 6.28, rad = H * (.22 + r() * .2);
        const x = pdX + Math.cos(ang) * rad * 1.3, y = pdY + Math.sin(ang) * rad * I * 1.1, a = H * (.018 + r() * .016);
        s += block(x, y, a, H * .004, "#4fae6a", "#2f7a48", "#3a8c55");
        if (r() < .3) s += Duck.diamond(x + a * .3, y - a * .15, a * .35, { fill: "#f6c1d4" });
      }
      s += `<g id="tripple" fill="none" stroke="#bff3ee" stroke-width="${Math.max(1.5, H * .0022)}">` +
           Array.from({ length: 4 }, () => `<path opacity="0"/>`).join("") + `</g>`;
      const swim = SwimDuck.build("tw");
      s += `<g id="tswim">${swim.body}</g>`;

      // stepping stones: a soft S-curve from the pond to the snow, three big coloured stones with flag ducks
      const stonePt = (u) => [Duck.lerp(stStart, stEnd, u), WH * (.62 + .09 * Math.sin(u * Math.PI * 3 - .4))];
      const BIG = [
        { u: 1 / 6, duck: "burmese-flag", top: "#efe3c2", l: "#d6c79f", rr: "#bcae86" },
        { u: 3 / 6, duck: "thai-flag", top: "#4a4fa8", l: "#363a86", rr: "#2a2d6e" },
        { u: 5 / 6, duck: "norway", top: "#4a86bb", l: "#386a98", rr: "#2b557c" },
      ];
      const stones = [];
      for (let n = 0; n <= 24; n++) {
        const u = n / 24;
        if (BIG.some((b) => Math.abs(b.u - u) < .05)) continue;
        stones.push({ u, a: H * (.028 + r() * .014) });
      }
      BIG.forEach((b) => stones.push({ u: b.u, a: H * .11, big: b }));
      stones.map((o) => ({ ...o, p: stonePt(o.u) })).sort((a, b) => a.p[1] - b.p[1]).forEach((o) => {
        const [x, y] = o.p;
        s += Duck.diamond(x, y + o.a * .1, o.a * 1.45, { fill: "none", stroke: "#d8fbf6", "stroke-width": Math.max(1.2, H * .0016), opacity: .3 });
        if (!o.big) { s += block(x, y, o.a, H * .012, "#9aa1a8", "#7a8188", "#646a70"); return; }
        const b = o.big;
        s += block(x, y, o.a, H * .03, b.top, b.l, b.rr);
        s += `<g ${b.duck === "norway" ? 'id="tbob"' : ""}>${Duck.place(b.duck, x, y + o.a * I * .15, H * .27, { anchor: "ground" })}</g>`;
      });

      // snowy island: pines, snow lumps, norway-winter, falling snow
      s += block(snX, snY, snA, H * .06, "#f4f6fb", "#c9d3e6", "#a9b6d0");
      const items = [];
      [[-.55, -.05], [-.3, -.25], [.15, -.3], [.5, -.1], [.6, .08], [-.62, .12]].forEach(([u, v]) =>
        items.push({ y: snY + v * snA * I * 2, svg: pine(snX + u * snA, snY + v * snA * I * 2, H * (.12 + r() * .06), H * (.035 + r() * .01)) }));
      [[-.25, .2], [.3, .25], [.05, -.15]].forEach(([u, v]) =>
        items.push({ y: snY + v * snA * I * 2, svg: block(snX + u * snA, snY + v * snA * I * 2, H * .025, H * .015, "#ffffff", "#dde5f2", "#c3cfe3") }));
      items.push({ y: snY + snA * I * .15, svg: Duck.place("norway-winter", snX, snY + snA * I * .15, H * .28, { anchor: "ground" }) });
      items.sort((a, b) => a.y - b.y).forEach((it) => (s += it.svg));
      let snow = "";
      for (let n = 0; n < 40; n++)
        snow += `<circle r="${f1(H * (.0018 + r() * .002))}" data-x="${f1(snX - snA * 1.3 + r() * snA * 2.6)}" data-ph="${r().toFixed(3)}" data-v="${(.5 + r() * .5).toFixed(2)}" fill="#ffffff" opacity=".8"/>`;
      s += `<g id="tsnow">${snow}</g>`;

      // tiled square with Work ducks
      s += block(sqX, sqY, sqA, H * .045, "#e3dccb", "#cfc8b8", "#b3ab99");
      const ta = sqA / 4, tb = ta * I, sqTop = sqY - sqA * I;
      const tile = (i, j) => [sqX + (i - j) * ta, sqTop + (i + j + 1) * tb];
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++)
        if ((i + j) % 2 === 0) { const [x, y] = tile(i, j); s += Duck.diamond(x, y, ta, { fill: Duck.C.paper }); }
      const WORK = [["data-engineer", 0, 0], ["librarian", 3, 0], ["epidemiologist", 0, 3], ["phd-student", 3, 3]];
      WORK.map(([n, i, j]) => ({ n, p: tile(i, j) })).sort((a, b) => a.p[1] - b.p[1])
        .forEach(({ n, p }) => (s += Duck.place(n, p[0], p[1] + tb * .3, H * .2, { anchor: "ground" })));

      stage.innerHTML = `<defs>${defs}${swim.defs}</defs><g id="tworld">${s}</g>` +
        Duck.text(W * .05, H * .92, "", Math.max(14, H * .018), "#e6f2f0", { spacing: 4, extra: 'id="tcap" opacity=".7" stroke="#0a1238" stroke-opacity=".5" stroke-width="4" paint-order="stroke"' });
      const $ = (q) => stage.querySelector(q);
      st = { W, H, WW, WH, HY, pdX, pdY, snX, snY, snA, stStart, stEnd, sqX, sqA, world: $("#tworld"), swim: $("#tswim"),
        rings: [...stage.querySelectorAll("#tripple path")], aur: $("#taurora"), bob: $("#tbob"),
        snow: [...stage.querySelectorAll("#tsnow circle")], cap: $("#tcap"), label: "" };
      st.k = (H * .19) / 273;
    },
    draw(t) {
      const { W, H, WW, WH, k } = st;
      // camera: closed ellipse, x sweeps the whole world and back, y drifts a little
      const th = (2 * Math.PI * t) / LOOP;
      const cx = (WW - W) / 2 * (1 - Math.cos(th)), cy = (WH - H) / 2 * (1 - Math.sin(th));
      st.world.setAttribute("transform", `translate(${f1(-cx)},${f1(-cy)})`);

      // swimming duck: slow figure drift along iso directions, bobbing
      const dx = Math.sin(t * .21) * H * .05, x = st.pdX + dx, y = st.pdY + dx * I * .4 + Math.sin(t * .13) * H * .01;
      st.swim.setAttribute("transform", `translate(${f1(x)},${f1(y)}) scale(${k.toFixed(4)}) translate(${-SwimDuck.WXA},${-SwimDuck.WY})`);
      SwimDuck.sink(st.swim, Math.sin(t * 1.6) * 3, .22);
      st.rings.forEach((el, n) => {
        const g = ((t / 5 + n / 4) % 1), a = k * (120 + 360 * Duck.ease.out(g)), b = a * I, ry = y - 57 * k;
        el.setAttribute("d", `M${f1(x - a)} ${f1(ry)}L${f1(x)} ${f1(ry - b)}L${f1(x + a)} ${f1(ry)}L${f1(x)} ${f1(ry + b)}Z`);
        el.setAttribute("opacity", (.5 * (1 - g) * (1 - g)).toFixed(3));
      });
      // norway duck hops a little every few seconds
      if (st.bob) { const p = (t % 4.5) / .5; st.bob.setAttribute("transform", `translate(0,${f1(p < 1 ? -Math.sin(Math.PI * p) * H * .025 : 0)})`); }
      // aurora sways
      st.aur.setAttribute("transform", `translate(${f1(Math.sin(t * .15) * H * .04)},0)`);
      st.aur.setAttribute("opacity", (.55 + .2 * Math.sin(t * .4)).toFixed(2));
      // snow falls through the sky over the island
      const top = st.HY * .1, bottom = st.snY + st.snA * I * 1.2;
      st.snow.forEach((c) => {
        const p = ((t * .05 * +c.dataset.v + +c.dataset.ph) % 1);
        c.setAttribute("cx", f1(+c.dataset.x + Math.sin(t * .7 + +c.dataset.ph * 9) * H * .01));
        c.setAttribute("cy", f1(top + p * (bottom - top)));
      });
      // caption: the area in the middle of the screen
      const mid = cx + W / 2;
      const label = mid < st.stStart ? "POND" : mid < st.stEnd ? "STEPPING STONES" : mid < st.sqX - st.sqA - W * .04 ? "WINTER" : "THE SQUARE";
      if (label !== st.label) { st.cap.textContent = `SLOW TOUR · ${label}`; st.label = label; }
    },
  });
})();
