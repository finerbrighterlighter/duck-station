// tiles-runtime.js nameRuleDuck as published before the base zones (main 1d7b22c): a cached copy must not match a zone entry (name-rules.test.ts)
const WIKI = "https://en.wikipedia.org/wiki/";
function nameRuleDuck(t, d, roll, au) {
  const ymd = new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10), md = ymd.slice(5);
  for (const [a, b, v, l = "", h = ""] of t.split("|").map((e) => e.split("~"))) {
    const k = a.length > 5 ? ymd : md;
    if (a == "x" ? roll * b < 1 : a == "a" ? au : a <= b ? k >= a && k <= b : k >= a || k <= b) {
      const u = h.startsWith("w:") ? WIKI + h.slice(2) : h;
      return [v, l, /^https:\/\//.test(u) ? u : ""];
    }
  }
  return ["", "", ""];
}
