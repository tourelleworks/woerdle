// Tests für die Fußzeile am PC und „Über die App“ in den Einstellungen (2.26, seit 2.27 am PC immer). Starten im Repo-Ordner mit: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const css = source("style.css");
const html = source("index.html");
const app = source("app.js");

// Liefert den Inhalt eines Abschnitts von seinem Anfang bis zur nächsten passenden schließenden Klammer.
function block(text, head) {
  const start = text.indexOf(head);
  assert.ok(start >= 0, "Block fehlt: " + head);
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "{") depth++;
    if (text[i] === "}") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  throw new Error("Block nicht geschlossen: " + head);
}

function between(text, from, to) {
  const start = text.indexOf(from);
  assert.ok(start >= 0, "Anfang fehlt: " + from);
  const end = text.indexOf(to, start);
  assert.ok(end > start, "Ende fehlt: " + to);
  return text.slice(start, end);
}

const footer = between(html, '<footer class="site-footer">', "</footer>");
const settings = between(html, '<dialog id="settings-dialog"', "</dialog>");

test("Fußzeile wie bei LabelCrop: links Version und Fehler melden, rechts Kontakt und Rechtliches", () => {
  const left = between(footer, '<div class="footer-app">', "</div>");
  assert.match(left, /<span data-app-version>/);
  assert.match(left, /<button type="button" class="twf-link" data-fehler-melden="1">Fehler melden<\/button>/);
  const right = between(footer, '<nav class="footer-nav"', "</nav>");
  assert.match(right, /<a href="mailto:kontakt@tourelleworks\.de">kontakt@tourelleworks\.de<\/a>/);
  assert.match(right, /<a href="https:\/\/tourelleworks\.de\/impressum\.html" target="_blank" rel="noopener">Impressum<\/a>/);
  assert.match(right, /<a href="https:\/\/tourelleworks\.de\/datenschutz\.html" target="_blank" rel="noopener">Datenschutz<\/a>/);
  // Die Fußzeile steht nach dem Spiel, nicht darin.
  assert.ok(html.indexOf("</main>") < html.indexOf('<footer class="site-footer">'));
});

test("Einstellungen: dieselben Angaben unten, nichts doppelt", () => {
  const about = between(settings, '<div class="settings-about">', '<p class="menu-fuss">');
  assert.match(about, /id="settings-report" class="twf-link about-link" data-fehler-melden="1">Fehler melden</);
  assert.match(about, /href="mailto:kontakt@tourelleworks\.de">kontakt@tourelleworks\.de</);
  assert.match(about, /href="https:\/\/tourelleworks\.de\/impressum\.html" target="_blank" rel="noopener">Impressum</);
  assert.match(about, /href="https:\/\/tourelleworks\.de\/datenschutz\.html" target="_blank" rel="noopener">Datenschutz</);
  assert.match(settings, /<p class="menu-fuss"><span class="settings-version" data-app-version>/);
  // Der Abschnitt steht unter dem Konto.
  assert.ok(settings.indexOf("data-tw-konto") < settings.indexOf("settings-about"));
  // Je zweimal im ganzen Dokument: einmal Fußzeile, einmal Einstellungen. Keine alte Versionszeile mehr.
  assert.equal(html.match(/data-fehler-melden/g).length, 2);
  assert.equal(html.match(/impressum\.html/g).length, 2);
  assert.equal(html.match(/data-app-version/g).length, 2);
  assert.doesNotMatch(html, /pwa-status/);
  assert.doesNotMatch(html, /Cedric/);
});

test("Fußzeile am PC immer (ohne Höhen-Bedingung), am Handy die Angaben in den Einstellungen", () => {
  assert.match(block(css, ".site-footer {"), /display: none;/);
  // Es gibt zwei Blöcke mit dieser Bedingung (Layout 2.25 und Fußzeile); gemeint ist der nach dem Fußzeilen-Kommentar.
  const shown = block(css.slice(css.indexOf("Am PC immer die Fußzeile")), "@media (min-width: 64rem) {");
  assert.doesNotMatch(css, /min-height: 50rem/);
  assert.match(shown, /\.site-footer \{ display: block; \}/);
  assert.match(shown, /\.settings-about,\n  \.settings-version \{ display: none; \}/);
  // Breite wie die Tastatur, damit sie bündig mit den Kopfknöpfen steht.
  assert.match(block(css, ".site-footer .inner {"), /width: min\(650px, calc\(100% - 16px\)\);/);
  assert.match(block(css, ".site-footer .inner {"), /justify-content: space-between;/);
});

test("Tippflächen 44 px", () => {
  assert.match(block(css, ".about-link {"), /min-height: 44px;/);
  const touch = block(css, "@media (max-width: 63.99rem), (pointer: coarse) {");
  assert.match(touch, /\.site-footer \.twf-link,\n  \.footer-nav a \{\n    display: inline-flex;\n    align-items: center;\n    min-height: 44px;/);
});

test("Version und Texte für beide Stellen", () => {
  assert.match(app, /document\.querySelectorAll\("\[data-app-version\]"\)/);
  assert.match(app, /showVersion\("v" \+ APP_VERSION\);/);
  assert.match(app, /showVersion\("v" \+ APP_VERSION \+ " ✓"\);/);
  assert.match(app, /document\.querySelectorAll\("\[data-fehler-melden\]"\)/);
  // Enter auf einem Fußzeilen-Link soll nicht zusätzlich raten.
  assert.match(app, /event\.target\.tagName === "BUTTON" \|\| event\.target\.tagName === "A"/);
});

test("Kein Fragezeichen-Operator im neuen Code", () => {
  const added = app.slice(app.indexOf("function showVersion"), app.indexOf("// PWA"));
  assert.doesNotMatch(added, /\?\.|\?\?| \? /);
});
