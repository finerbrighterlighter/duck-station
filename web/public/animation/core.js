// Saver runner. Each mode: Saver.mode(name, { set, title, seconds, needs, setup(stage, W, H), draw(t) }).
// needs: data chunks the mode uses beyond assets.js ("boxes", "bp"); the runner loads them before setup.
// draw(t) must depend only on t (seconds since the mode started) and on state made in setup,
// so ?t= can freeze any frame for a screenshot.
// Heavy modes may add <canvas class="mode-layer"> to document.body (position fixed, inset 0, z-index 1,
// pointer-events none); the runner removes it when the mode changes. The SVG stage stays underneath.
// URL: ?set=duck|classic|mac  ?mode=name (loop one mode)  ?order=a,b,c  ?t=12.5 (freeze one frame)
//      ?clean=1 (no label, no controls: for a real screensaver)
// A mode joins a set with def.set ("duck" when not given).
// Controls: a bar with set, previous, pause, next and speed; it shows on mouse move or tap and hides
// after 3 s. Keys: left/right arrow mode, space pause, F speed (1x, 2x, 4x), L hold (stay on this mode),
// 1 2 3 set (Duck, Windows, Mac). ?hold=1 starts in hold.
// Stage units: setup gets W, H in stage units, at least 800 × 600 (see size()); the viewBox scales them to the screen.
const Saver = (() => {
  const modes = [];
  const byName = {};
  const q = new URLSearchParams(location.search);
  // set id → button label. The Windows homages keep the id "classic"; ?set=windows works too.
  const SETS = [["duck", "Duck"], ["classic", "Windows"], ["mac", "Mac"]];
  const SPEEDS = [1, 2, 4];
  const ICONS = {};
  let stage, hud, ui, idx = 0, cur = null, paused = false, switching = false, ready = false, token = 0;
  let set = ({ windows: "classic" })[q.get("set")] || q.get("set") || "duck", speed = 1, vt = 0, last = 0;
  // hold: stay on the current mode (it keeps animating); only the automatic switch to the next mode stops
  let hold = q.get("hold") === "1";

  function mode(name, def) { def.name = name; modes.push(def); byName[name] = def; }

  // Modes draw on a stage at least MIN_W units wide and MIN_H units high. A smaller screen (a phone, upright
  // or on its side) gets the same layout, scaled down by the viewBox, so text with a minimum font size never
  // runs past the edge or into other text.
  const MIN_W = 800, MIN_H = 600;
  function size() {
    const W = window.innerWidth, H = window.innerHeight, k = Math.max(1, MIN_W / W, MIN_H / H);
    return [Math.round(W * k), Math.round(H * k)];
  }

  function list() {
    if (q.get("mode")) return [byName[q.get("mode")]];
    if (q.get("order")) return q.get("order").split(",").map((n) => byName[n]).filter(Boolean);
    return modes.filter((m) => (m.set || "duck") === set);
  }

  // then(): called after setup (the ?t= freeze draws its frame there). A mode with def.needs waits for its chunks;
  // a newer begin() while it waits wins.
  function begin(i, then) {
    idx = (i + list().length) % list().length;
    cur = list()[idx];
    const mine = ++token, m = cur;
    ready = false;
    const missing = (m.needs || []).filter((c) => !Duck.has(c));
    if (!missing.length) return setup(m, then);
    stage.innerHTML = "";
    document.querySelectorAll(".mode-layer").forEach((e) => e.remove());
    hud.textContent = `${m.title || m.name}: loading`;
    Duck.need(missing).then(() => { if (mine === token) setup(m, then); },
                            (e) => { if (mine === token) { hud.style.display = ""; hud.textContent = `${m.name}: ${e.message}`; } });
  }

  function setup(m, then) {
    const [W, H] = size();
    // Portrait screens (phones): a landscape-built mode (def.portrait === "fit") gets a 5:4 stage in the middle,
    // and its full-size background rect is stretched to the real height, so nothing is cut off at the sides.
    const fit = m.portrait === "fit" && H > W * 1.2;
    const Hm = fit ? Math.round(W * 0.8) : H, pad = (H - Hm) / 2;
    stage.setAttribute("viewBox", `0 ${-pad} ${W} ${H}`);
    stage.innerHTML = "";
    // A mode may add its own <canvas class="mode-layer"> (fixed, full screen) for heavy drawing; remove the last one's.
    document.querySelectorAll(".mode-layer").forEach((e) => e.remove());
    m.setup(stage, W, Hm);
    if (fit) stage.querySelectorAll(":scope > rect").forEach((r) => {
      if (+r.getAttribute("width") === W && +r.getAttribute("height") === Hm && !r.getAttribute("y")) {
        r.setAttribute("y", -pad); r.setAttribute("height", H);
      }
    });
    hud.textContent = `${idx + 1}/${list().length} · ${m.title || m.name}`;
    vt = 0;
    ready = true;
    paint();
    if (then) then();
  }

  // Fade out, switch, fade in. No mode draws while switching (a mode must never see a negative t).
  function next(step = 1, to = null) {
    if (switching) return;
    switching = true;
    stage.style.opacity = 0;
    document.querySelectorAll(".mode-layer").forEach((e) => { e.style.transition = "opacity .6s"; e.style.opacity = 0; });
    setTimeout(() => { begin(to === null ? idx + step : to); stage.style.opacity = 1; switching = false; }, 600);
  }

  function chooseSet(s) {
    if (s === set && !q.get("mode") && !q.get("order")) return;
    set = s; q.delete("mode"); q.delete("order"); q.set("set", s);
    history.replaceState(null, "", "?" + q.toString());
    next(0, 0);
  }

  function togglePause() { paused = !paused; paint(); }
  function toggleHold() {
    hold = !hold;
    if (hold) q.set("hold", "1"); else q.delete("hold");
    history.replaceState(null, "", "?" + q.toString());
    paint();
  }
  function cycleSpeed() { speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; paint(); }

  // Virtual time: real frame time × speed, so pause and fast forward never jump.
  // A long gap (hidden tab) counts as at most 0.1 s.
  function loop(now) {
    requestAnimationFrame(loop);   // schedule first: an error in a mode must not stop the loop
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (paused || switching || !ready) return;
    vt += dt * speed;
    try {
      cur.draw(vt);
    } catch (e) {
      hud.textContent = `${cur.name}: ${e.message}`;
      console.error(e);
    }
    if (!hold && !q.get("mode") && vt > (cur.seconds || 30)) next();
  }

  // ---------- controls ----------
  function buildUI() {
    const css = document.createElement("style");
    css.textContent = `
      #ctl { position: fixed; right: 16px; bottom: 16px; z-index: 3; display: flex; align-items: center; gap: 2px;
             padding: 4px 6px; border-radius: 10px; background: rgba(10,12,16,.62);
             font: 500 12px/1 "JetBrains Mono", ui-monospace, monospace; letter-spacing: .04em; color: #9aa0a8;
             transition: opacity .4s; user-select: none; -webkit-user-select: none; }
      #ctl.hide { opacity: 0; pointer-events: none; }
      #ctl button { font: inherit; letter-spacing: inherit; color: inherit; background: none; border: 0; padding: 0 9px;
                    height: 32px; min-width: 32px; cursor: pointer; display: inline-flex; align-items: center;
                    justify-content: center; -webkit-tap-highlight-color: transparent; }
      #ctl button:hover { color: #f2f2f2; }
      #ctl button.on { color: #f2f2f2; text-decoration: underline; text-underline-offset: 5px; }
      #ctl button[data-a="hold"].on { background: rgba(255,255,255,.14); border-radius: 7px; }
      #ctl svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.6;
                 stroke-linecap: round; stroke-linejoin: round; }
      #ctl .sep { width: 1px; height: 14px; background: rgba(255,255,255,.16); margin: 0 4px; }
      #ctl .name { padding: 0 6px 0 4px; white-space: nowrap; }
      @media (max-width: 640px) {
        #ctl { left: 50%; right: auto; transform: translateX(-50%); bottom: max(12px, env(safe-area-inset-bottom)); }
      }
      /* Touch screens: lift the bar above a browser's bottom bar (iPhone Safari's tab bar floats over the page) */
      @media (pointer: coarse) {
        #ctl { bottom: calc(env(safe-area-inset-bottom, 0px) + 64px); }
      }
      @media (max-width: 640px) {
        #ctl .name, #ctl .sep.n { display: none; }
        #ctl button { padding: 0 7px; height: 36px; }
      }
      body.ui-idle { cursor: none; }`;
    document.head.appendChild(css);
    ui = document.createElement("div");
    ui.id = "ctl";
    const icon = (d) => `<svg viewBox="0 0 16 16" aria-hidden="true">${d}</svg>`;
    ICONS.prev = icon('<path d="M4 3v10M12 3.5 6 8l6 4.5"/>');
    ICONS.next = icon('<path d="M12 3v10M4 3.5 10 8l-6 4.5"/>');
    ICONS.pause = icon('<path d="M5.5 3.5v9M10.5 3.5v9"/>');
    ICONS.play = icon('<path d="M5 3.5v9l7.5-4.5z"/>');
    ICONS.hold = icon('<path d="M3 6.5V5.5a2 2 0 0 1 2-2h7.5M10.5 1.5l2 2-2 2M13 9.5v1a2 2 0 0 1-2 2H3.5M5.5 14.5l-2-2 2-2"/>');
    ui.innerHTML =
      SETS.map(([s, label], i) => `<button data-set="${s}" title="${label} set (${i + 1})">${label}</button>`).join("") +
      `<span class="sep"></span>` +
      `<button data-a="prev" title="Previous (left arrow)" aria-label="Previous">${ICONS.prev}</button>` +
      `<button data-a="pause" title="Pause (space)" aria-label="Pause">${ICONS.pause}</button>` +
      `<button data-a="next" title="Next (right arrow)" aria-label="Next">${ICONS.next}</button>` +
      `<button data-a="speed" title="Speed (F)" aria-label="Speed">1x</button>` +
      `<button data-a="hold" title="Stay on this mode (L)" aria-label="Stay on this mode">${ICONS.hold}</button>` +
      `<span class="sep n"></span><span class="name"></span>`;
    document.body.appendChild(ui);
    ui.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.set) chooseSet(b.dataset.set);
      else if (b.dataset.a === "prev") next(-1);
      else if (b.dataset.a === "next") next(1);
      else if (b.dataset.a === "pause") togglePause();
      else if (b.dataset.a === "speed") cycleSpeed();
      else if (b.dataset.a === "hold") toggleHold();
      wake();
    });
    let timer = 0;
    const wake = () => {
      ui.classList.remove("hide"); document.body.classList.remove("ui-idle");
      clearTimeout(timer);
      timer = setTimeout(() => { if (!ui.matches(":hover")) { ui.classList.add("hide"); document.body.classList.add("ui-idle"); } }, 3000);
    };
    ["mousemove", "pointerdown", "touchstart"].forEach((ev) => addEventListener(ev, wake, { passive: true }));
    wake();
  }

  function paint() {
    if (!ui) return;
    ui.querySelectorAll("[data-set]").forEach((b) => b.classList.toggle("on", !q.get("mode") && !q.get("order") && b.dataset.set === set));
    const p = ui.querySelector('[data-a="pause"]');
    p.innerHTML = paused ? ICONS.play : ICONS.pause; p.title = paused ? "Play (space)" : "Pause (space)";
    p.setAttribute("aria-label", paused ? "Play" : "Pause");
    ui.querySelector('[data-a="speed"]').textContent = speed + "x";
    const h = ui.querySelector('[data-a="hold"]');
    h.classList.toggle("on", hold || !!q.get("mode"));
    h.title = hold ? "Stays on this mode (L): click to move on again" : "Stay on this mode (L)";
    if (cur) ui.querySelector(".name").textContent = `${idx + 1}/${list().length} · ${cur.title || cur.name}`;
  }

  function start() {
    stage = document.getElementById("stage");
    hud = document.getElementById("hud");
    if (q.get("clean")) document.body.classList.add("clean");
    if (q.has("t")) {
      // Frozen frame. Headless Chromium can report a smaller window first, so redraw on every resize.
      const freeze = () => begin(idx, () => { cur.draw(parseFloat(q.get("t"))); document.title = "ready"; });
      freeze();
      addEventListener("resize", freeze);
      return;
    }
    if (!q.get("clean")) { buildUI(); hud.style.display = "none"; }
    begin(0);
    addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight") next(1);
      else if (e.key === "ArrowLeft") next(-1);
      else if (e.key === " ") { e.preventDefault(); togglePause(); }
      else if (e.key === "f" || e.key === "F") cycleSpeed();
      else if (e.key === "l" || e.key === "L") toggleHold();
      else if (["1", "2", "3"].includes(e.key)) chooseSet(SETS[+e.key - 1][0]);
    });
    addEventListener("resize", () => begin(idx));
    last = performance.now();
    requestAnimationFrame(loop);
  }

  return { mode, start, modes };
})();
