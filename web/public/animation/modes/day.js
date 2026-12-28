// 7. Duck's day: one iso floor tile, nine short scenes from morning coffee to sleep.
// The sky follows the clock; the duck hops between variants.
(() => {
  const PER = 6;
  const SCENES = [
    { name: "coffee", hour: 7.0, label: "COFFEE" },
    { name: "laptop", hour: 9.0, label: "FOCUS" },
    { name: "deadline", hour: 11.0, label: "DEADLINE" },
    { name: "reviewer-2", hour: 13.0, label: "REVIEWER 2" },
    { name: "sad", hour: 14.5, label: "SAD" },
    { name: "thinking", hour: 16.0, label: "THINKING" },
    { name: "published", hour: 17.5, label: "PUBLISHED" },
    { name: "popcorn", hour: 20.0, label: "POPCORN" },
    { name: "sleep", hour: 22.5, label: "SLEEP" },
  ];
  // sky keyframes: hour, top colour, bottom colour
  const SKY = [
    [5.5, "#141a3a", "#3a3260"], [7, "#6f8fc8", "#f6c39a"], [9, "#7cc3e8", "#d9f0f2"],
    [12, "#4fb0e6", "#c4e8f3"], [15, "#62afe0", "#dcecd6"], [17, "#7f9fd2", "#f7d39a"],
    [18.6, "#3d3f7a", "#ee8a68"], [20, "#1a2150", "#463a6c"], [22, "#0a1030", "#17204a"], [24, "#070b22", "#111a3c"],
  ];
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const mix = (a, b, p) => "#" + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * p).toString(16).padStart(2, "0")).join("");
  function sky(h) {
    let i = 0;
    while (i < SKY.length - 2 && h > SKY[i + 1][0]) i++;
    const [h0, t0, b0] = SKY[i], [h1, t1, b1] = SKY[i + 1];
    const p = Duck.clamp((h - h0) / (h1 - h0));
    return [mix(t0, t1, p), mix(b0, b1, p)];
  }
  const nightOf = (h) => Math.max(Duck.span(h, 18.8, 20.5), 1 - Duck.span(h, 5.8, 7.2));
  let st;

  function clock(t) {
    const i = Math.min(SCENES.length - 1, Math.floor(t / PER)), u = (t - i * PER) / PER;
    const h0 = SCENES[i].hour, h1 = i + 1 < SCENES.length ? SCENES[i + 1].hour : 24;
    return h0 + (h1 - h0) * Duck.clamp(u);
  }

  // kit pixel -> screen, for the current variant (duck anchored at its shadow centre / ground)
  function kitPt(name, x, y) {
    const d = Duck.get(name), sh = d.groups.find((g) => g.id === "shadow").bbox;
    return [st.cx + (x - (sh[0] + sh[2]) / 2) * st.k, st.cy + (y - d.ground) * st.k];
  }
  function duckTf(name, dx, dy, sy = 1) {
    const d = Duck.get(name), sh = d.groups.find((g) => g.id === "shadow").bbox;
    const k = st.k;
    return `translate(${(st.cx + dx).toFixed(1)},${(st.cy + dy).toFixed(1)}) scale(${k.toFixed(4)},${(k * sy).toFixed(4)}) translate(${-(sh[0] + sh[2]) / 2},${-d.ground})`;
  }

  // scene extras: built once per scene, animated in draw
  function extras(i, name) {
    const { H, k } = st;
    const r = Duck.rng(900 + i);
    const P = (x, y) => kitPt(name, x, y);
    const sw = Math.max(2, H * .003);
    let s = "";
    if (name === "coffee") {
      // steam rises from the mug's top face (kit "coffee" group, bbox 255-357 x 249-384), not from the beak
      // The mug sits right under the beak, so short wisps curl out to the left, away from the face.
      const [x, y] = P(305, 292);
      for (let n = 0; n < 3; n++) {
        const ox = (n - 1) * 12 * k;
        s += `<path class="ani" data-n="${n}" d="M${x + ox} ${y}c${-10 * k} ${-8 * k} ${-4 * k} ${-18 * k} ${-14 * k} ${-26 * k}" ` +
             `fill="none" stroke="#ffffff" stroke-width="${sw * 1.4}" stroke-linecap="round"/>`;
      }
    } else if (name === "laptop") {
      const [x, y] = P(450, 380);
      ["{ }", "</>", "01", "fn", ";"].forEach((g, n) =>
        s += `<g class="ani" data-n="${n}">${Duck.text(x + (n - 2) * 22 * k, y, g, H * .028, Duck.C.navy, { weight: 700, anchor: "middle" })}</g>`);
    } else if (name === "deadline") {
      const [x, y] = P(30, 60);
      const cw = H * .17, ch = H * .1;
      s += `<g class="card" transform="translate(${x - cw * 1.05},${y})"><g transform="rotate(-6)">` +
           `<rect width="${cw}" height="${ch}" fill="${Duck.C.paper}" stroke="${Duck.C.graphite}" stroke-width="${sw}"/>` +
           `<rect width="${cw}" height="${ch * .3}" fill="#d62828"/>` +
           Duck.text(cw / 2, ch * .78, "DUE TODAY", H * .022, Duck.C.graphite, { weight: 700, anchor: "middle" }) + `</g></g>`;
      const [dx, dy] = P(190, 70);
      s += `<path class="drop" d="M${dx} ${dy}q${-6 * k * 1.5} ${14 * k * 1.5} 0 ${18 * k * 1.5}q${6 * k * 1.5} ${-4 * k * 1.5} 0 ${-18 * k * 1.5}Z" fill="#8fd3ff" stroke="${Duck.C.navy}" stroke-width="${sw * .6}"/>`;
    } else if (name === "reviewer-2") {
      const [x, y] = P(480, 20);
      const fw = H * .3, fh = H * .1;
      s += `<g class="stamp" data-x="${x}" data-y="${y}"><g transform="rotate(-13)">` +
           `<rect x="${-fw / 2}" y="${-fh / 2}" width="${fw}" height="${fh}" fill="none" stroke="#d62828" stroke-width="${H * .007}"/>` +
           `<rect x="${-fw / 2 + H * .009}" y="${-fh / 2 + H * .009}" width="${fw - H * .018}" height="${fh - H * .018}" fill="none" stroke="#d62828" stroke-width="${H * .0025}"/>` +
           Duck.text(0, fh * .2, "REJECTED", H * .05, "#d62828", { weight: 800, anchor: "middle", spacing: H * .004 }) + `</g></g>`;
    } else if (name === "sad") {
      const [x, y] = P(270, -60);
      const cw = 220 * k, ch = 60 * k;
      s += `<g class="cloud"><rect x="${x - cw / 2}" y="${y - ch}" width="${cw}" height="${ch}" rx="${ch / 2}" fill="#8a93a6"/>` +
           `<circle cx="${x - cw * .12}" cy="${y - ch}" r="${ch * .7}" fill="#8a93a6"/><circle cx="${x + cw * .18}" cy="${y - ch * .9}" r="${ch * .5}" fill="#8a93a6"/>`;
      for (let n = 0; n < 7; n++)
        s += `<path class="ani" data-n="${n}" data-x="${(x - cw * .4 + n * cw * .8 / 6).toFixed(1)}" data-y="${y}" data-ph="${r().toFixed(3)}" ` +
             `stroke="#5c8fd6" stroke-width="${sw}" stroke-linecap="round" d="M0 0l${-3 * k} ${18 * k}"/>`;
      s += `</g>`;
    } else if (name === "thinking") {
      const [x, y] = P(380, 30);
      const R = H * .075;
      s += `<circle class="b0" cx="${x}" cy="${y}" r="${R * .16}" fill="#ffffff"/>` +
           `<circle class="b1" cx="${x + R * .5}" cy="${y - R * .55}" r="${R * .28}" fill="#ffffff"/>` +
           `<g class="b2"><circle cx="${x + R * 1.5}" cy="${y - R * 1.7}" r="${R}" fill="#ffffff"/>` +
           Duck.text(x + R * 1.5, y - R * 1.7 + R * .38, "?", R * 1.1, Duck.C.navy, { weight: 800, anchor: "middle", extra: 'class="q"' }) +
           Duck.text(x + R * 1.5, y - R * 1.7 + R * .38, "!", R * 1.1, "#e0a800", { weight: 800, anchor: "middle", extra: 'class="e" opacity="0"' }) + `</g>`;
    } else if (name === "published") {
      const cols = [Duck.C.yellow, Duck.C.navy, "#d62828", "#2fb37a", "#ff6700", "#ffffff"];
      for (let n = 0; n < 46; n++) {
        const a = H * (.007 + r() * .007);
        s += `<g class="ani" data-x="${(st.W * (.22 + r() * .56)).toFixed(1)}" data-v="${(.12 + r() * .1).toFixed(3)}" data-d="${(r() * 1.2).toFixed(2)}" ` +
             `data-ph="${(r() * 6.28).toFixed(2)}">${Duck.diamond(0, 0, a, { fill: cols[n % cols.length] })}</g>`;
      }
    } else if (name === "popcorn") {
      const [x, y] = P(320, 268);
      for (let n = 0; n < 6; n++)
        s += `<g class="ani" data-x="${x}" data-y="${y}" data-vx="${((n % 2 ? 1 : -1) * (.6 + r() * 1.2)).toFixed(2)}" data-d="${(n * .55).toFixed(2)}">` +
             Duck.diamond(0, 0, 17 * k, { fill: "#fff6d8", stroke: "#e0b84a", "stroke-width": sw * .5 }) + `</g>`;
    } else if (name === "sleep") {
      const [x, y] = P(380, 150);
      for (let n = 0; n < 3; n++)
        s += `<g class="ani" data-x="${x}" data-y="${y}" data-n="${n}">${Duck.text(0, 0, "z", H * (.03 + n * .008), Duck.C.paper, { weight: 700 })}</g>`;
    }
    return s;
  }

  Saver.mode("day", {
    title: "Duck's day", seconds: PER * SCENES.length, portrait: "fit",
    setup(stage, W, H) {
      const cx = W / 2, cy = H * .63, a = H * .42, b = a * Duck.ISO, th = H * .05;
      st = { W, H, cx, cy, k: (H * .46) / 510, built: -1 };
      const r = Duck.rng(31);
      let stars = "";
      for (let n = 0; n < 70; n++)
        stars += `<circle cx="${(r() * W).toFixed(0)}" cy="${(r() * H * .62).toFixed(0)}" r="${(H * (.0012 + r() * .0018)).toFixed(2)}" data-ph="${(r() * 6.28).toFixed(2)}" fill="#f4f1ea"/>`;
      const block = `<path d="M${cx - a} ${cy}L${cx} ${cy + b}L${cx} ${cy + b + th}L${cx - a} ${cy + th}Z" fill="#cfc8b8"/>` +
                    `<path d="M${cx + a} ${cy}L${cx} ${cy + b}L${cx} ${cy + b + th}L${cx + a} ${cy + th}Z" fill="#b3ab99"/>` +
                    Duck.diamond(cx, cy, a, { fill: Duck.C.paper }) +
                    Duck.diamond(cx, cy, a * .86, { fill: "none", stroke: "#e2dccd", "stroke-width": Math.max(2, H * .003) });
      stage.innerHTML =
        `<defs><linearGradient id="dsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" id="ds0"/><stop offset="1" id="ds1"/></linearGradient></defs>` +
        `<rect width="${W}" height="${H}" fill="url(#dsky)"/>` +
        `<g id="dstars">${stars}</g>` +
        `<circle id="dsun" r="${H * .045}" fill="#fff1a8"/><circle id="dmoon" r="${H * .035}" fill="#f4f1ea"/>` +
        block + `<rect id="dtint" width="${W}" height="${H}" fill="#0b1230" opacity="0"/>` +
        `<g id="dshadow"></g><g id="dduck"></g><g id="dx"></g>` +
        Duck.text(W * .05, H * .92, "", Math.max(14, H * .022), Duck.C.graphite, { spacing: 4, weight: 600, extra: 'id="dcap"' });
      const $ = (q) => stage.querySelector(q);
      Object.assign(st, { s0: $("#ds0"), s1: $("#ds1"), stars: [...stage.querySelectorAll("#dstars circle")], starG: $("#dstars"),
        sun: $("#dsun"), moon: $("#dmoon"), sh: $("#dshadow"), duck: $("#dduck"), x: $("#dx"), tint: $("#dtint"), cap: $("#dcap") });
    },
    draw(t) {
      const { W, H } = st;
      const T = PER * SCENES.length;
      const tt = ((t % T) + T) % T;
      const i = Math.min(SCENES.length - 1, Math.floor(tt / PER)), u = tt - i * PER;
      const sc = SCENES[i];
      if (st.built !== i) {
        st.sh.innerHTML = `<g>${Duck.svg(sc.name, { only: ["shadow"] })}</g>`;
        st.duck.innerHTML = `<g>${Duck.svg(sc.name, { shadow: "drop", skip: ["zzz"] })}</g>`;
        st.x.innerHTML = extras(i, sc.name);
        st.ani = [...st.x.querySelectorAll(".ani")];
        st.built = i;
      }
      // sky, sun, moon, stars, tint
      const h = clock(tt);
      const [top, bot] = sky(h);
      st.s0.setAttribute("stop-color", top); st.s1.setAttribute("stop-color", bot);
      const night = nightOf(h);
      st.starG.setAttribute("opacity", night.toFixed(3));
      if (night > 0) st.stars.forEach((s, n) => s.setAttribute("opacity", (.5 + .5 * Math.sin(t * 1.3 + +s.dataset.ph)).toFixed(2)));
      const sp = Duck.clamp((h - 6) / 13.2);
      st.sun.setAttribute("cx", (W * (.08 + .84 * sp)).toFixed(1));
      st.sun.setAttribute("cy", (H * (.62 - .52 * Math.sin(Math.PI * sp))).toFixed(1));
      st.sun.setAttribute("opacity", (1 - Duck.span(h, 18.0, 18.9)).toFixed(2));
      const mp = Duck.clamp((h - 19) / 6);
      st.moon.setAttribute("cx", (W * (.12 + .5 * mp)).toFixed(1));
      st.moon.setAttribute("cy", (H * (.42 - .28 * Math.sin(Math.PI * .5 * mp))).toFixed(1));
      st.moon.setAttribute("opacity", Duck.span(h, 19.2, 20.2).toFixed(2));
      st.tint.setAttribute("opacity", (night * .32).toFixed(3));
      // caption: clock rounded to 5 minutes
      const mins = Math.floor((h * 60) / 5) * 5;
      const hh = String(Math.floor(mins / 60) % 24).padStart(2, "0"), mm = String(mins % 60).padStart(2, "0");
      st.cap.textContent = `${hh}:${mm} · ${sc.label}`;
      st.cap.setAttribute("fill", night > .4 || h < 6.6 ? Duck.C.paper : Duck.C.graphite);
      st.cap.setAttribute("opacity", ".75");

      // hop centred on each scene change: up in the last .3 s, down in the first .3 s
      let hp = 0;
      if (u > PER - .3) hp = (u - (PER - .3)) / .6;
      else if (u < .3 && tt >= PER) hp = (u + .3) / .6;
      const lift = Math.sin(Math.PI * hp) * H * .06;
      const land = Math.exp(-Math.pow((u - .38) / .09, 2)) * (tt >= PER ? 1 : 0);  // squash right after landing
      const breathe = sc.name === "sleep" ? Math.sin(t * 1.4) * .012 : Math.sin(t * 2.1) * .006;
      st.duck.firstChild.setAttribute("transform", duckTf(sc.name, 0, -lift, 1 - land * .06 + breathe));
      st.sh.firstChild.setAttribute("transform", duckTf(sc.name, 0, 0));
      st.sh.firstChild.setAttribute("opacity", (1 - lift / (H * .06) * .5).toFixed(2));

      // scene extras
      const k = st.k;
      if (sc.name === "coffee") st.ani.forEach((p, n) => {
        const c = ((u * .45 + n / 3) % 1);
        p.setAttribute("transform", `translate(${(-c * 90 * k).toFixed(1)},${(-c * 22 * k).toFixed(1)})`);
        p.setAttribute("opacity", (Math.sin(Math.PI * c) * .85).toFixed(2));
      });
      if (sc.name === "laptop") st.ani.forEach((p, n) => {
        const c = ((u * .35 + n / 5) % 1);
        p.setAttribute("transform", `translate(${(Math.sin(c * 6 + n) * 6 * k).toFixed(1)},${(-c * 150 * k).toFixed(1)})`);
        p.setAttribute("opacity", (Math.sin(Math.PI * c) * .8).toFixed(2));
      });
      if (sc.name === "deadline") {
        const c = st.x.querySelector(".card"), dr = st.x.querySelector(".drop");
        c.setAttribute("opacity", Duck.span(u, .5, .9).toFixed(2));
        c.firstChild.setAttribute("transform", `rotate(${(-6 + Math.sin(u * 9) * 2 * Duck.span(u, 2, 2.5) * (1 - Duck.span(u, 4, 4.5))).toFixed(2)})`);
        const dc = (u * .7) % 1;
        dr.setAttribute("transform", `translate(${(-dc * 14 * k).toFixed(1)},${(dc * 70 * k).toFixed(1)})`);
        dr.setAttribute("opacity", (Math.sin(Math.PI * dc)).toFixed(2));
      }
      if (sc.name === "reviewer-2") {
        const s = st.x.querySelector(".stamp");
        const p = Duck.span(u, 1.6, 1.85);
        const sc2 = 2.4 - 1.4 * Duck.ease.in(p);
        const shake = p >= 1 ? Math.exp(-(u - 1.85) * 9) * Math.sin((u - 1.85) * 60) * H * .004 : 0;
        s.setAttribute("transform", `translate(${(+s.dataset.x + shake).toFixed(1)},${s.dataset.y}) scale(${sc2.toFixed(3)})`);
        s.setAttribute("opacity", (p > 0 ? .3 + .65 * p : 0).toFixed(2));
      }
      if (sc.name === "sad") {
        const c = st.x.querySelector(".cloud");
        c.setAttribute("opacity", Duck.span(u, .4, 1.0).toFixed(2));
        c.setAttribute("transform", `translate(${(Math.sin(t * .8) * 6 * k).toFixed(1)},0)`);
        st.ani.forEach((p) => {
          const cc = ((u * 1.3 + +p.dataset.ph) % 1);
          p.setAttribute("transform", `translate(${p.dataset.x},${(+p.dataset.y + 8 * k + cc * 130 * k).toFixed(1)})`);
          p.setAttribute("opacity", (Math.sin(Math.PI * cc) * Duck.span(u, 1, 1.4)).toFixed(2));
        });
      }
      if (sc.name === "thinking") {
        ["b0", "b1", "b2"].forEach((c, n) => st.x.querySelector("." + c).setAttribute("opacity", Duck.span(u, .5 + n * .4, .8 + n * .4).toFixed(2)));
        const flip = Duck.span(u, 3.8, 4.0);
        st.x.querySelector(".q").setAttribute("opacity", (1 - flip).toFixed(2));
        st.x.querySelector(".e").setAttribute("opacity", flip.toFixed(2));
      }
      if (sc.name === "published") st.ani.forEach((p) => {
        const age = u - .5 - +p.dataset.d;
        const fall = age * +p.dataset.v * H;
        const ph = +p.dataset.ph;
        p.setAttribute("transform", `translate(${(+p.dataset.x + Math.sin(age * 2 + ph) * H * .02).toFixed(1)},${(-H * .05 + fall).toFixed(1)}) scale(${Math.cos(age * 4 + ph).toFixed(2)},1)`);
        p.setAttribute("opacity", age > 0 ? (1 - Duck.span(u, 5.2, 5.9)).toFixed(2) : "0");
      });
      if (sc.name === "popcorn") st.ani.forEach((p) => {
        const c = ((u + +p.dataset.d) % 1.6) / 1.6;
        const x = +p.dataset.x + +p.dataset.vx * c * 110 * k;
        const y = +p.dataset.y - (Math.sin(Math.PI * c) * 200 - c * 60) * k;
        p.setAttribute("transform", `translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${(c * 180).toFixed(0)})`);
        p.setAttribute("opacity", (1 - Duck.span(c, .8, 1)).toFixed(2));
      });
      if (sc.name === "sleep") st.ani.forEach((p, n) => {
        const c = ((u * .3 + n / 3) % 1);
        p.setAttribute("transform", `translate(${(+p.dataset.x + c * 90 * k + Math.sin(c * 7) * 8 * k).toFixed(1)},${(+p.dataset.y - c * 170 * k).toFixed(1)})`);
        p.setAttribute("opacity", (Math.sin(Math.PI * c) * .9).toFixed(2));
      });
    },
  });
})();
