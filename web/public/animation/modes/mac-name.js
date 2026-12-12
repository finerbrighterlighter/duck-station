// Mac homage: Duck Name (the idea of the old OS X "Computer Name" saver).
// A faint kit duck with the computer's name under it stays still, then every PER seconds it
// cross-fades to a new place on screen, far from the last one. Each move shows the next kit variant
// (Colour group first, then Props, Work, Places, Seasons); the name takes a soft tint of that duck's
// plumage. A small clock line sits under the name. Name: URL ?name=, else "my mac".
// Two copies (A and B) take turns: slot k uses copy k % 2. A copy is rebuilt only when its slot
// changes (once per PER seconds); a cross-fade writes two opacities. Places come from Duck.rng.
// Clock: wall time captured once in setup, plus t (frozen ?t= frames show 09:41 + t).
(() => {
  const PER = 8, FADE = 1.6, SLOTS = 24;
  const SKIP = /^(exploded|parts-sheet|blueprint|invert$|ink$|night$)/;   // drawings, or too dark to read faint
  let st;

  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const hex = (c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  const lum = ([r, g, b]) => .2126 * r + .7152 * g + .0722 * b;

  // Soft tint for the name: the lightest body fill of the duck, mixed 55% toward light grey.
  function tint(name) {
    const b = Duck.get(name).groups.find((g) => g.id === "body");
    const fills = b ? [...b.svg.matchAll(/fill="(#[0-9a-fA-F]{6})"/g)].map((m) => rgb(m[1])) : [];
    if (!fills.length) return "#d9dce1";
    const c = fills.reduce((a, x) => (lum(x) > lum(a) ? x : a));
    return hex(c.map((v, i) => Duck.lerp(v, rgb("#d9dce1")[i], .55)));
  }

  Saver.mode("duck-name", {
    set: "mac", title: "Duck Name", seconds: 40,
    setup(stage, W, H) {
      const q = new URLSearchParams(location.search);
      const name = (q.get("name") || "my mac").slice(0, 40);
      const now = q.has("t") ? new Date(2001, 0, 1, 9, 41) : new Date();
      const list = ["Colour", "Props", "Work", "Places", "Seasons"].flatMap((g) => Duck.group(g)).filter((n) => !SKIP.test(n));
      const dh = H * .18;
      let fs = H * .042;
      // Karla is a proportional sans: about 0.56 em per character is a safe estimate.
      const tw = (n) => n * .56 * fs;
      if (tw(name.length) > W * .8) fs = (W * .8) / (name.length * .56);
      const fc = fs * .42, gap = H * .035;
      const bw = Math.max(dh * 1.25, tw(name.length)), bh = dh + gap + fs + fc * 2;
      // Pair is drawn around (0, 0) = centre of its box; a margin keeps it fully on screen.
      const mx = bw / 2 + W * .04, my = bh / 2 + H * .05;
      const r = Duck.rng(7031);
      const pos = [[W / 2, H / 2]];
      for (let k = 1; k < SLOTS; k++) {
        const [px, py] = pos[k - 1];
        let best = null, bd = -1;
        for (let tries = 0; tries < 12; tries++) {
          const c = [mx + r() * (W - 2 * mx), my + r() * (H - 2 * my)];
          const d = Math.hypot((c[0] - px) / W, (c[1] - py) / H);
          if (d > bd) { bd = d; best = c; }
          if (d > .45 && tries > 3) break;
        }
        pos.push(best);
      }
      stage.innerHTML = `<defs><radialGradient id="nm-bg" cx=".5" cy=".45" r=".75">` +
        `<stop offset="0" stop-color="#24272d"/><stop offset="1" stop-color="#0b0c0e"/></radialGradient></defs>` +
        `<rect width="${W}" height="${H}" fill="url(#nm-bg)"/>` +
        `<g id="nm-a" opacity="0"></g><g id="nm-b" opacity="0"></g>`;
      st = { name, now, list, pos, dh, fs, fc, gap, bh, el: [stage.querySelector("#nm-a"), stage.querySelector("#nm-b")], cache: [{}, {}] };
    },
    draw(t) {
      const k = Math.floor(t / PER), u = t % PER;
      const x = Duck.ease.inOut(Duck.span(u, PER - FADE, PER));
      const first = k === 0 ? Duck.ease.inOut(Duck.span(t, 0, FADE)) : 1;
      const clock = (slot) => {
        const d = new Date(st.now.getTime() + slot * PER * 1000);   // time when that slot appears
        return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      };
      const set = (i, slot, op) => {
        const c = st.cache[i], el = st.el[i];
        if (slot !== c.slot) {
          const duck = st.list[slot % st.list.length];
          const { dh, fs, fc, gap, bh } = st, top = -bh / 2;
          el.innerHTML = `<g opacity=".32">${Duck.place(duck, 0, top + dh / 2, dh, { shadow: "drop" })}</g>` +
            Duck.text(0, (top + dh + gap + fs * .8).toFixed(1), esc(st.name), fs.toFixed(1), tint(duck),
              { family: "Karla, Helvetica Neue, Arial, sans-serif", weight: 300, anchor: "middle", spacing: (fs * .02).toFixed(2), extra: 'opacity=".75"' }) +
            Duck.text(0, (bh / 2 - fc * .3).toFixed(1), clock(slot), fc.toFixed(1), "#7d828c",
              { anchor: "middle", spacing: (fc * .2).toFixed(1), extra: 'opacity=".8"' });
          c.slot = slot;
        }
        const [px, py] = st.pos[slot % st.pos.length];
        const tr = `translate(${px.toFixed(1)},${py.toFixed(1)})`, o = op.toFixed(2);
        if (tr !== c.tr) { el.setAttribute("transform", tr); c.tr = tr; }
        if (o !== c.o) { el.setAttribute("opacity", o); c.o = o; }
      };
      set(k % 2, k, (1 - x) * first);
      set((k + 1) % 2, k + 1, x);
    },
  });
})();
