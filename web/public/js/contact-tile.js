// Contact tile (lib/contact-tile.ts). The address is a link to the OpenStreetMap search without script. A hover, a focus
// or a press loads the map chooser (/js/contact-map.js, /css/contact-map.css; not on the page: home page budget), which
// turns the link into a button; a press opens the chooser.
let p;
const load = () => p ??= (document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/contact-map.css" })),
  import(new URL("contact-map.js", import.meta.url)));

export function run(d = document, get = load) {
  for (const a of d.querySelectorAll(".ct-address a")) {
    a.onpointerenter = a.onfocus = () => get().then((m) => m.button(a));
    a.onclick = async (e) => {
      e.preventDefault();
      const m = await get();
      m.open(m.button(a));
    };
  }
}

if (typeof document != "undefined") run();
