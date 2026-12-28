// GoatCounter on the main host only (crossover plan R1). Beta, the archive, tailnet and local
// previews load this file too and never count. Same tag as Hugo's: the CSP allows gc.zgo.at.
// Not count-main.js: Hugo serves its own count-main.js (it reads document.currentScript, null in a
// module), and browsers keep /js/* for an hour (R6).
if (location.hostname === "htunteza.com") {
  const s = document.createElement("script");
  s.async = true;
  s.dataset.goatcounter = "https://stats.htunteza.com/count";
  s.dataset.goatcounterSettings = '{"allow_local": false}';
  s.src = "https://gc.zgo.at/count.js";
  document.head.append(s);
}
