// Mac homage: Quack of the Day (the idea of the old OS X "Word of the Day" saver).
// A dark background with one soft radial glow that drifts slowly. A large card shows a duck-themed
// word, its sound, its part of speech and a short definition, with a matching kit duck beside it.
// The card slides in, holds about 9 s, slides out, and the next word follows. The card is rebuilt
// only when the word changes; per frame we write one transform and one opacity (and the glow place).
// All text is JetBrains Mono, so width = characters × 0.6 em; font sizes shrink to fit the column.
(() => {
  const PER = 10.5, IN = .9, OUT = .9;
  const WORDS = [
    ["waddle", "/ˈwɒd.əl/", "verb", "to walk with short steps, rocking from side to side", "duck"],
    ["quack", "/kwæk/", "noun", "the loud, flat call of a duck; also a fake expert", "quack"],
    ["imputation", "/ˌɪm.pjʊˈteɪ.ʃən/", "noun", "filling in missing values with plausible guesses", "imputation"],
    ["thanaka", "/θəˈnæ.kə/", "noun", "Burmese cosmetic paste made from ground tree bark", "burmese"],
    ["deadline", "/ˈded.laɪn/", "noun", "the moment after which the coffee stops helping", "deadline"],
    ["fjord", "/fjɔːd/", "noun", "a long, narrow inlet of sea between steep cliffs", "norway"],
    ["datathon", "/ˈdeɪ.tə.θɒn/", "noun", "a marathon of data work, run on snacks and energy drinks", "datathon"],
    ["songkran", "/sǒŋ.kraːn/", "noun", "the Thai New Year water festival in April", "songkran"],
    ["reviewer 2", "/rɪˈvjuː.ə ˈtuː/", "noun", "the reader who wanted a different paper", "reviewer-2"],
    ["aurora", "/ɔːˈrɔː.rə/", "noun", "curtains of green light in the polar night sky", "aurora"],
    ["sceptic", "/ˈskep.tɪk/", "noun", "one who asks for the evidence first", "sceptic"],
    ["dabble", "/ˈdæb.əl/", "verb", "to feed at the surface, tail up; to try a little", "swimming"],
    ["counterfactual", "/ˌkaʊn.tə.ˈfæk.tʃu.əl/", "adj.", "about what would have happened otherwise", "counterfactual"],
  ];
  let st;

  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const MONO = Duck.C.mono, EM = .6;

  // Greedy wrap into lines of at most n characters.
  function wrap(s, n) {
    const lines = [""];
    for (const w of s.split(" ")) {
      const cur = lines[lines.length - 1];
      if (cur && (cur + " " + w).length > n) lines.push(w); else lines[lines.length - 1] = cur ? cur + " " + w : w;
    }
    return lines;
  }

  // Card for word i, drawn in card coordinates (0, 0) to (cw, ch).
  function card(i) {
    const { cw, ch } = st;
    const [word, ipa, pos, def, v] = WORDS[i % WORDS.length];
    const duck = DUCK_META[v] ? v : "duck";
    const pad = ch * .1, dx = cw * .33;                     // duck column width
    const tx = dx + pad * .4, col = cw - tx - pad;          // text column start and width
    const fit = (s, base) => Math.min(base, col / (s.length * EM));
    const fWord = fit(word, ch * .19);
    const fIpa = fit(ipa + "   " + pos, ch * .068);
    const defSize = ch * .062;
    let lines = wrap(def, Math.floor(col / (defSize * EM)));
    let fDef = defSize;
    if (lines.length > 3) { fDef = defSize * .85; lines = wrap(def, Math.floor(col / (fDef * EM))); }
    const fTag = ch * .036;
    let y = fTag;
    let head = `<rect width="${cw}" height="${ch}" rx="${ch * .04}" fill="url(#wd-card)" stroke="#2e333c" stroke-width="${Math.max(1, ch / 400)}"/>` +
      `<rect x="${dx}" y="${pad}" width="${Math.max(1, ch / 500)}" height="${ch - 2 * pad}" fill="#2e333c"/>` +
      Duck.place(duck, dx / 2, ch * .53, ch * .62);
    let out = Duck.text(tx, y, "QUACK OF THE DAY", fTag.toFixed(1), Duck.C.orange, { spacing: (fTag * .3).toFixed(1), weight: 700 });
    // letter-spacing for the tag adds 0.3 em per char; it is short, so it fits any column
    y += pad * .5 + fWord * .95;
    out += Duck.text(tx, y, esc(word), fWord.toFixed(1), Duck.C.yellow, { weight: 800 });
    y += fWord * .2 + fIpa * 1.5;
    out += `<text x="${tx}" y="${y.toFixed(1)}" font-family="${MONO}" font-size="${fIpa.toFixed(1)}" fill="#9aa3b2">` +
      `${esc(ipa)}<tspan fill="#ff8c3a" font-style="italic">   ${esc(pos)}</tspan></text>`;
    y += fIpa * .6 + pad * .45;
    out += `<rect x="${tx}" y="${y.toFixed(1)}" width="${(col * .18).toFixed(1)}" height="${Math.max(2, ch / 250)}" fill="${Duck.C.yellow}" opacity=".6"/>`;
    y += pad * .35;
    lines.forEach((l) => { y += fDef * 1.35; out += Duck.text(tx, y.toFixed(1), esc(l), fDef.toFixed(1), "#e6e8ec", { weight: 400 }); });
    y += fDef * .3;                                         // descenders
    const top = Math.max(pad * .7, (ch - y) / 2);           // centre the text block in the card
    return head + `<g transform="translate(0,${top.toFixed(1)})">${out}</g>`;
  }

  Saver.mode("duck-word", {
    set: "mac", title: "Quack of the Day", seconds: 50,
    setup(stage, W, H) {
      const cw = Math.min(W * .72, H * 1.3), ch = Math.min(H * .5, cw * .48);
      stage.innerHTML = `<defs>` +
        `<radialGradient id="wd-glow"><stop offset="0" stop-color="#1d3a7a" stop-opacity=".9"/>` +
        `<stop offset=".5" stop-color="#00205b" stop-opacity=".45"/><stop offset="1" stop-color="#00205b" stop-opacity="0"/></radialGradient>` +
        `<radialGradient id="wd-glow2"><stop offset="0" stop-color="#ff6700" stop-opacity=".16"/><stop offset="1" stop-color="#ff6700" stop-opacity="0"/></radialGradient>` +
        `<linearGradient id="wd-card" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1f232a"/><stop offset="1" stop-color="#15171b"/></linearGradient>` +
        `</defs><rect width="${W}" height="${H}" fill="#07090e"/>` +
        `<circle id="wd-g1" r="${(Math.max(W, H) * .6).toFixed(0)}" fill="url(#wd-glow)"/>` +
        `<circle id="wd-g2" r="${(Math.max(W, H) * .4).toFixed(0)}" fill="url(#wd-glow2)"/>` +
        `<g id="wd-card-g"></g>`;
      st = { W, H, cw, ch, g: stage.querySelector("#wd-card-g"), g1: stage.querySelector("#wd-g1"), g2: stage.querySelector("#wd-g2"),
             built: -1, cache: {} };
    },
    draw(t) {
      const { W, H, cw, ch, cache } = st;
      // drifting glow: slow, rounded to whole pixels so most frames write nothing
      const p1 = `translate(${Math.round(W * (.3 + .2 * Math.sin(t * .05)))},${Math.round(H * (.35 + .2 * Math.sin(t * .037 + 1)))})`;
      const p2 = `translate(${Math.round(W * (.72 + .15 * Math.sin(t * .043 + 2)))},${Math.round(H * (.7 + .15 * Math.cos(t * .031)))})`;
      if (p1 !== cache.p1) { st.g1.setAttribute("transform", p1); cache.p1 = p1; }
      if (p2 !== cache.p2) { st.g2.setAttribute("transform", p2); cache.p2 = p2; }

      const n = Math.floor(t / PER), u = t % PER;
      if (st.built !== n) { st.g.innerHTML = card(n); st.built = n; cache.tr = cache.op = ""; }
      const a = Duck.ease.out(Duck.span(u, 0, IN)), b = Duck.ease.in(Duck.span(u, PER - OUT, PER));
      const x = (W - cw) / 2 + W * .06 * (1 - a) - W * .06 * b, y = (H - ch) / 2;
      const tr = `translate(${x.toFixed(1)},${y.toFixed(1)})`, op = (a * (1 - b)).toFixed(2);
      if (tr !== cache.tr) { st.g.setAttribute("transform", tr); cache.tr = tr; }
      if (op !== cache.op) { st.g.setAttribute("opacity", op); cache.op = op; }
    },
  });
})();
