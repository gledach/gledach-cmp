// Static server for the screenshot example site. Proxies nothing: the banner script is served from /gledach-cmp.js,
// config/consent requests go straight to the local Worker (cross-origin, allowed via the site's allowed origins).
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const PORT = Number(process.env.PORT || 4188);
const here = new URL(".", import.meta.url).pathname;
const banner = new URL("../../packages/banner/dist/gledach-cmp.js", import.meta.url).pathname;
const API = process.env.API || "http://127.0.0.1:8799";

// English variant of the example site for the English banner screenshot (?lang=en).
const EN = [
  ['lang="de"', 'lang="en"'],
  ["Café Lindenhof – Beispielseite", "Café Lindenhof – example site"],
  ['aria-label="Hauptnavigation"', 'aria-label="Main navigation"'],
  ["Speisekarte", "Menu"], ["Über uns", "About us"], ["Veranstaltungen", "Events"], ["Kontakt", "Contact"],
  ["Frisch geröstet, mitten in der Altstadt.", "Freshly roasted, in the heart of the old town."],
  ["Frühstück, hausgemachter Kuchen und Kaffee aus kleinen Röstereien – jeden Tag ab 8 Uhr.", "Breakfast, homemade cake and coffee from small roasters – every day from 8 am."],
  ["Tisch reservieren", "Book a table"],
  ["<h2>Frühstück</h2><p>Regionale Zutaten, vegetarische und vegane Optionen.</p>", "<h2>Breakfast</h2><p>Regional ingredients, vegetarian and vegan options.</p>"],
  ["<h2>Kuchen</h2><p>Täglich frisch gebacken in unserer eigenen Küche.</p>", "<h2>Cake</h2><p>Baked fresh every day in our own kitchen.</p>"],
  ["<h2>Events</h2><p>Lesungen und Livemusik jeden zweiten Freitag im Monat.</p>", "<h2>Events</h2><p>Readings and live music every second Friday of the month.</p>"],
  ["Besuchen Sie uns", "Visit us"],
  ["(Beispielseite)", "(example site)"],
  ["Datenschutzerklärung", "Privacy policy"], ["Impressum", "Imprint"], ["Cookie-Einstellungen", "Cookie settings"],
];


createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  if (p === "/" || p === "/index.html") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end((() => { let h = readFileSync(here + "index.html", "utf8").replace("__API__", API); if (url.searchParams.get("lang") === "en") for (const [a, b] of EN) h = h.replaceAll(a, b); return h; })());
  } else if (p === "/gledach-cmp.js") {
    res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" }).end(readFileSync(banner));
  } else res.writeHead(404).end("not found");
}).listen(PORT, "127.0.0.1", () => console.log(`showcase on http://localhost:${PORT}`));
