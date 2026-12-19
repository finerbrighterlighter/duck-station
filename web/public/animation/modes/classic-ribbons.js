// Classic homage: Duck Ribbons. Long twisting ribbons sweep across black. Each ribbon head runs on a
// smooth Lissajous-like path; segment k of the body sits where the head was at t - k*DT, so a frame
// depends only on t. Quads are sorted into five shade paths by the twist (cos of the phase), so the
// strip reads as 3D with only a few path elements per ribbon. A small flying duck leads now and then.
(() => {
  const SEG = 60, DT = .08, FLY = 22, FLY_ON = 10;   // duck leads ribbon 0 for 10 s of every 22 s
  let st;

  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const mix = (a, b, k) => { const A = hex(a), B = hex(b);
    return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * k).toString(16).padStart(2, "0")).join(""); };

  // per ribbon: front tone and back tone (the other face of the strip). Brightness follows how much
  // a face turns to the viewer (|cos| of the twist), in four steps per face.
  const TONES = [["#ffdc00", "#ff8a00"], ["#ff6700", "#c43d00"], ["#4a7fe0", "#1d3f8f"], ["#f4f1ea", "#ffc94d"]];
  const shades = ([f, b]) => [mix(b, "#000000", .55), mix(b, "#000000", .32), mix(b, "#000000", .12), b,
                              mix(f, "#000000", .45), mix(f, "#000000", .22), f, mix(f, "#ffffff", .35)];

  function head(R, s) {
    const { W, H, ax, ay, fx, fy, px, py } = R;
    return [W / 2 + W * .5 * (Math.sin(fx * s + px) * .78 + Math.sin(fx * 2.31 * s + px * 1.7) * .22) * ax,
            H / 2 + H * .5 * (Math.sin(fy * s + py) * .75 + Math.sin(fy * 1.73 * s + py * .6) * .25) * ay];
  }

  Saver.mode("duck-ribbons", {
    set: "classic", title: "Duck Ribbons", seconds: 40,
    setup(stage, W, H) {
      const r = Duck.rng(9091);
      const ribbons = [];
      let html = `<rect width="${W}" height="${H}" fill="#000"/>`;
      for (let i = 0; i < 4; i++) {
        const R = {
          W, H, ax: .8 + r() * .15, ay: .75 + r() * .15, fx: .32 + r() * .16, fy: .41 + r() * .2,
          px: r() * 6.28, py: r() * 6.28, w: H * (.06 + r() * .035), tw: 1.6 + r() * 1.0, tp: r() * 6.28, off: i * 7.3 + r() * 3,
        };
        const sh = shades(TONES[i]);
        html += `<g>` + sh.map((c) => `<path fill="${c}" stroke="${c}" stroke-width="1" stroke-linejoin="round"/>`).join("") +
          `<path fill="none" stroke="${mix(TONES[i][0], "#ffffff", .7)}" stroke-width="${(H * .0025).toFixed(1)}" stroke-linecap="round"/></g>`;
        ribbons.push(R);
      }
      const fh = H * .1;
      html += `<g id="rbduck" transform="scale(0)"><g>${Duck.place("flying", 0, 0, fh, { shadow: "drop" })}</g>` +
        `<g style="display:none">${Duck.place("flying", 0, 0, fh, { shadow: "drop", flip: true })}</g></g>`;
      stage.innerHTML = html;
      [...stage.children].slice(1, 5).forEach((g, i) => { ribbons[i].paths = [...g.children]; ribbons[i].d = []; });
      const duck = stage.querySelector("#rbduck");
      st = { W, H, ribbons, duck, faces: [...duck.children], fh, side: 0 };
    },
    draw(t) {
      const { H } = st;
      for (const R of st.ribbons) {
        const s0 = t + R.off;
        const pts = [];
        for (let k = 0; k <= SEG + 1; k++) pts.push(head(R, s0 - (k - 1) * DT));   // pts[1] is the head
        const out = ["", "", "", "", "", "", "", ""];
        let edge = "", pen = false, prev = null;
        for (let k = 1; k <= SEG; k++) {
          const [x, y] = pts[k];
          const dx = pts[k - 1][0] - pts[k + 1][0], dy = pts[k - 1][1] - pts[k + 1][1];
          const L = Math.hypot(dx, dy) || 1;
          const c = Math.cos(R.tw * (s0 - k * DT) + R.tp);           // twist laid down with the path: -1 back .. 1 front
          const taper = Math.sin(Math.PI * Math.min(1, (k - .5) / SEG * 1.02)) ** .6 * Math.min(1, k / 3);
          const hw = R.w * taper * c / 2;
          const nx = -dy / L * hw, ny = dx / L * hw;
          const cur = [x + nx, y + ny, x - nx, y - ny, c];
          if (prev) {
            const cm = (prev[4] + c) / 2;
            const a = Math.abs(cm), lv = a < .3 ? 0 : a < .55 ? 1 : a < .8 ? 2 : 3;
            const bin = (cm > 0 ? 4 : 0) + lv;
            out[bin] += `M${prev[0].toFixed(1)} ${prev[1].toFixed(1)}L${cur[0].toFixed(1)} ${cur[1].toFixed(1)}` +
              `L${cur[2].toFixed(1)} ${cur[3].toFixed(1)}L${prev[2].toFixed(1)} ${prev[3].toFixed(1)}Z`;
            // light edge on the side that faces us
            if (cm > .3) {
              edge += `${pen ? "L" : "M" + prev[0].toFixed(1) + " " + prev[1].toFixed(1) + "L"}${cur[0].toFixed(1)} ${cur[1].toFixed(1)}`;
              pen = true;
            } else pen = false;
          }
          prev = cur;
        }
        out.push(edge);
        out.forEach((d, i) => { if (d !== R.d[i]) { R.paths[i].setAttribute("d", d || "M0 0"); R.d[i] = d; } });
      }
      // flying duck in front of ribbon 0's head, grows in and shrinks out
      const R = st.ribbons[0], s0 = t + R.off;
      const u = t % FLY, k = Duck.ease.out(Duck.span(u, 1, 2)) * (1 - Duck.ease.in(Duck.span(u, FLY_ON, FLY_ON + 1)));
      let tr = "scale(0)";
      if (k > 0) {
        const [x, y] = head(R, s0), [x2, y2] = head(R, s0 + .04);
        let dx = x2 - x, dy = y2 - y;
        const L = Math.hypot(dx, dy) || 1;
        const left = dx < 0;
        let a = left ? Math.atan2(-dy, -dx) : Math.atan2(dy, dx);
        a = Duck.clamp(a, -.6, .6) * 180 / Math.PI;
        const lead = st.fh * .75;
        tr = `translate(${(x + dx / L * lead).toFixed(1)},${(y + dy / L * lead).toFixed(1)}) rotate(${a.toFixed(1)}) scale(${k.toFixed(3)})`;
        const side = left ? 1 : 0;
        if (side !== st.side) { st.faces[st.side].style.display = "none"; st.faces[side].style.display = ""; st.side = side; }
      }
      if (tr !== st.tr) { st.duck.setAttribute("transform", tr); st.tr = tr; }
    },
  });
})();
