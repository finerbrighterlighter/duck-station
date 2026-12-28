// 9. Duck clock: HH:MM built from isometric cubes; the kit duck stands on the last minute digit.
// On a digit change the old cubes drop out, the new cubes drop in, and the duck hops.
(() => {
  // 5x7 digit font, rows top to bottom
  const FONT = {
    0: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    1: ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    2: ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
    3: ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    4: ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    5: ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    6: ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
    7: ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    8: ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    9: ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  };
  const SLOT_X = [0, 6, 14, 20]; // column of each digit; colon at 12
  const COLS = 25, ROWS = 7;
  const FACES = [ // [top, left (front of the wall), right] per digit slot
    ["#ffdc00", "#ffb400", "#ff8c00"],
    ["#ffe14d", "#ffbc1a", "#ff9410"],
    ["#ffd400", "#ffa800", "#ff7a00"],
    ["#ffdc00", "#ffb000", "#ff6700"],
  ];
  const DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
  const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const ANIM = 1.8; // seconds of the change animation after a minute starts
  let st;

  const digits = (d) => { const h = d.getHours(), m = d.getMinutes(); return [Math.floor(h / 10), h % 10, Math.floor(m / 10), m % 10]; };

  // Iso cube; (0,0) is its bottom vertex. Columns sit on the screen-horizontal diagonal (X+k, Y-k),
  // so neighbours touch edge to edge and the digits read straight across.
  function cube(e, faces) {
    const c = e * .866, s = e * .5;
    const top = `M0 ${-e}L${c} ${-e - s}L0 ${-2 * e}L${-c} ${-e - s}Z`;
    const left = `M${-c} ${-e - s}L0 ${-e}L0 0L${-c} ${-s}Z`;
    const right = `M0 ${-e}L${c} ${-e - s}L${c} ${-s}L0 0Z`;
    return `<path d="${top}" fill="${faces[0]}"/><path d="${left}" fill="${faces[1]}"/><path d="${right}" fill="${faces[2]}"/>`;
  }

  Saver.mode("clock", {
    title: "Duck clock", seconds: 40,
    setup(stage, W, H) {
      const frozen = new URLSearchParams(location.search).has("t");
      const base = frozen ? new Date(2026, 11, 6, 9, 41, 50).getTime() : Date.now();
      // each font pixel = 1 column x 2 cubes; column pitch 1.732e, cube pitch e
      const e = Math.min(W * .8 / (COLS * 1.732), H * .55 / (ROWS * 2 + 6));
      const ox = W / 2 - (COLS - 1) * e * .866, oy = H * .5 + ROWS * e + e * 1.2;
      const P = (X, Z) => [ox + X * e * 1.732, oy - Z * e];
      const fs = Math.max(14, H * .02);
      let floor = ""; // a plinth row of dark cubes under the digits
      for (let X = -1; X <= COLS; X++) { const [x, y] = P(X, -1); floor += `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)})">${cube(e, ["#2b2e35", "#212329", "#1b1d21"])}</g>`; }
      const dots = `<pattern id="ckd" width="${Math.round(H / 30)}" height="${Math.round(H / 30)}" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.4" fill="#24272d"/></pattern>`;
      stage.innerHTML = `<defs>${dots}</defs><rect width="${W}" height="${H}" fill="${Duck.C.graphite}"/><rect width="${W}" height="${H}" fill="url(#ckd)"/>` +
        `<g id="ckw">${floor}<g id="ck0"></g><g id="ck1"></g><g id="ckc"></g><g id="ck2"></g><g id="ck3"></g><g id="ckdk"></g>` +
        Duck.text(W / 2, oy + e * 2.6, "", fs, "#c9cdd4", { anchor: "middle", spacing: 8, weight: 700, extra: 'id="ckdate"' }) +
        Duck.text(W / 2, oy + e * 2.6 + fs * 1.9, "", fs * .8, "#6b707a", { anchor: "middle", spacing: 4, extra: 'id="cksec"' }) + `</g>`;
      // colon: two cubes at rows 2 and 4 (from the bottom: Z = 4 and 2)
      const colon = [9, 8, 5, 4].map((Z) => { const [x, y] = P(12, Z); return `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)})">${cube(e, ["#f4f1ea", "#d9d4c7", "#b9b3a4"])}</g>`; }).join("");
      stage.querySelector("#ckc").innerHTML = colon;
      st = { W, H, e, P, base, wall: stage.querySelector("#ckw"), colon: stage.querySelector("#ckc"),
        slots: [0, 1, 2, 3].map((i) => ({ g: stage.querySelector("#ck" + i), key: null })),
        duck: stage.querySelector("#ckdk"), date: stage.querySelector("#ckdate"), sec: stage.querySelector("#cksec") };
      st.duck.innerHTML = `<g>${Duck.svg("duck")}</g>`;
    },
    draw(t) {
      const { W, H, e, P } = st;
      const now = new Date(st.base + t * 1000);
      const into = now.getSeconds() + now.getMilliseconds() / 1000; // seconds into this minute
      const prev = new Date(now.getTime() - into * 1000 - 1);
      const dNew = digits(now), dOld = digits(prev);
      const anim = into < ANIM;
      // slow drift of the whole wall against burn-in
      const drift = `translate(${(Math.sin(t * .05) * W * .03).toFixed(1)},${(Math.sin(t * .037 + 1) * H * .025).toFixed(1)})`;
      st.wall.setAttribute("transform", drift);

      st.slots.forEach((sl, i) => {
        const changing = anim && dOld[i] !== dNew[i];
        const key = changing ? `${dOld[i]}>${dNew[i]}` : `${dNew[i]}`;
        if (sl.key !== key) {
          const layer = (dg, cls) => {
            const cells = [];
            FONT[dg].forEach((row, r) => [...row].forEach((ch, col) => { if (ch === "1") { const Z = 2 * (ROWS - 1 - r); cells.push([SLOT_X[i] + col, Z], [SLOT_X[i] + col, Z + 1]); } }));
            cells.sort((a, b) => a[1] - b[1]);
            return `<g class="${cls}">` + cells.map(([X, Z]) => {
              const [x, y] = P(X, Z);
              return `<g data-x="${x.toFixed(1)}" data-y="${y.toFixed(1)}" data-z="${Z}" data-c="${X - SLOT_X[i]}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})">${cube(e, FACES[i])}</g>`;
            }).join("") + `</g>`;
          };
          sl.g.innerHTML = changing ? layer(dOld[i], "old") + layer(dNew[i], "new") : layer(dNew[i], "new");
          sl.old = sl.g.querySelector(".old") ? [...sl.g.querySelector(".old").children] : [];
          sl.nw = [...sl.g.querySelector(".new").children];
          sl.key = key;
        }
        if (changing) {
          const drop = H * .9;
          sl.old.forEach((n) => { // bottom rows fall first, then the rest
            const a = (+n.dataset.z) * .02 + (+n.dataset.c) * .03;
            const p = Duck.ease.in(Duck.span(into, a, a + .55));
            n.setAttribute("transform", `translate(${n.dataset.x},${(+n.dataset.y + p * drop).toFixed(1)})`);
            n.setAttribute("opacity", (1 - Duck.span(into, a + .3, a + .55)).toFixed(2));
          });
          sl.nw.forEach((n) => { // new cubes land bottom row first
            const a = .45 + (+n.dataset.z) * .05 + (+n.dataset.c) * .025;
            const p = Duck.ease.bounce(Duck.span(into, a, a + .55));
            n.setAttribute("transform", `translate(${n.dataset.x},${(+n.dataset.y - (1 - p) * drop).toFixed(1)})`);
            n.setAttribute("opacity", into > a ? 1 : 0);
          });
        } else if (sl.nw[0] && sl.nw[0].getAttribute("opacity") !== null) {
          sl.nw.forEach((n) => { n.setAttribute("transform", `translate(${n.dataset.x},${n.dataset.y})`); n.removeAttribute("opacity"); });
        }
      });

      // duck on the last minute digit: stands on the top-row cube nearest the middle
      const standCol = (dg) => { const row = FONT[dg][0]; let best = 2, bd = 9; [...row].forEach((ch, c) => { if (ch === "1" && Math.abs(c - 2) < bd) { bd = Math.abs(c - 2); best = c; } }); return best; };
      const cOld = standCol(dOld[3]), cNew = standCol(dNew[3]);
      let col = cNew, hop = 0;
      if (anim && dOld[3] !== dNew[3]) {
        const p = Duck.span(into, .05, 1.5);
        col = Duck.lerp(cOld, cNew, Duck.ease.inOut(p));
        hop = Math.sin(Math.PI * p) * e * 4.5;
      } else {
        hop = Math.max(0, Math.sin(t * 2.2)) ** 8 * e * .25; // small idle bob
      }
      const [fx, fy] = P(SLOT_X[3] + col, ROWS * 2 - 1);
      st.duck.firstChild.setAttribute("transform", Duck.transform("duck", fx, fy - e * 1.35 - hop, e * 4.6, { anchor: "ground" }));
      // colon blinks with the seconds
      st.colon.setAttribute("opacity", (into % 1 < .5 ? 1 : .25));
      st.date.textContent = `${DAYS[now.getDay()]} ${String(now.getDate()).padStart(2, "0")} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
      st.sec.textContent = `LOCAL TIME · ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}`;
    },
  });
})();
