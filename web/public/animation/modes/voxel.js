// 6. Voxel build: the duck builds itself box by box (feet first), holds, then crumbles; next variant.
(() => {
  const PER = 9.5; // seconds per duck
  let st;

  function pickList() {
    const order = ["Master", "Colour", "Expressions", "Props", "Work", "Places", "Seasons", "Poses"];
    const r = Duck.rng(11);
    const names = order.flatMap((g) => Duck.group(g)).filter((n) => Duck.boxes(n).length && !/exploded|parts-sheet/.test(n));
    for (let i = names.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [names[i], names[j]] = [names[j], names[i]]; }
    return ["duck", ...names];
  }

  Saver.mode("voxel", {
    title: "Voxel build", needs: ["boxes"], seconds: PER * 3, portrait: "fit",
    setup(stage, W, H) {
      stage.innerHTML = `<rect width="${W}" height="${H}" fill="${Duck.C.navy}"/>` +
        Duck.diamond(W / 2, H * .80, H * .36, { fill: "#0a2a6b" }) + `<g id="vx"></g>` +
        Duck.text(W * .05, H * .92, "", Math.max(14, H * .018), "#5a74b0", { spacing: 4, extra: 'id="cap"' });
      st = { W, H, g: stage.querySelector("#vx"), cap: stage.querySelector("#cap"), list: pickList(), built: -1 };
    },
    draw(t) {
      const { W, H } = st;
      const n = Math.floor(t / PER), u = t % PER;
      const name = st.list[n % st.list.length];
      if (st.built !== n) {
        const d = Duck.get(name);
        const items = Duck.boxes(name).map((b) => ({ svg: b.svg, shadow: b.part === "shadow" }));
        const r = Duck.rng(n * 97 + 5);
        items.forEach((it, i) => { it.delay = it.shadow ? 0 : .25 + i * (3.0 / items.length); it.spin = r(); it.fall = .4 + r() * .9; });
        st.items = items;
        st.g.innerHTML = `<g transform="${Duck.transform(name, W / 2, H * .80, H * .62, { anchor: "ground" })}">` +
          `<g ${Duck.attrStr(d.attrs)}>` + items.map((it) => `<g>${it.svg}</g>`).join("") + `</g></g>`;
        st.nodes = [...st.g.firstChild.firstChild.children];
        st.cap.textContent = `${name.toUpperCase()} · ${items.length - 1} BLOCKS`;
        st.built = n;
      }
      const drop = H * 1.1;
      st.items.forEach((it, i) => {
        const node = st.nodes[i];
        if (it.shadow) { node.setAttribute("opacity", (Duck.span(u, 0, .6) * (1 - Duck.span(u, 7.0, 8.2))).toFixed(2)); return; }
        const inn = Duck.ease.bounce(Duck.span(u, it.delay, it.delay + .55));
        const fall = Duck.ease.in(Duck.span(u, 7.0 + it.spin * .9, 7.0 + it.spin * .9 + it.fall));
        const y = -drop * (1 - inn) + drop * 1.2 * fall;
        // write only on change: Safari repaints the SVG for every attribute write
        const tr = `translate(0,${y.toFixed(1)})`, op = (inn > 0 ? 1 - fall : 0).toFixed(2);
        if (tr !== it.tr) { node.setAttribute("transform", tr); it.tr = tr; }
        if (op !== it.op) { node.setAttribute("opacity", op); it.op = op; }
      });
    },
  });
})();
