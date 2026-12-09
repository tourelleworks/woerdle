// Tests für Version, „Fehler melden“, Kontakt und Rechtliches in den Einstellungen (2.28).
// Das Wortsuchspiel hat als Ausnahme keine Fußzeile, auch am PC nicht. Starten im Repo-Ordner mit: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const css = source("style.css");
const html = source("index.html");
const app = source("app.js");

// Liefert einen CSS-Block von seinem Anfang bis zur passenden schließenden Klammer.
function block(head) {
  const start = css.indexOf(head);
  assert.ok(start >= 0, "Block fehlt: " + head);
  let depth = 0;
  for (let i = start; i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}") {
      depth--;
      if (depth === 0) return css.slice(start, i + 1);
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

const settings = between(html, '<dialog id="settings-dialog"', "</dialog>");

test("Keine Fußzeile, weder im Markup noch im CSS", () => {
  assert.doesNotMatch(html, /<footer|site-footer|footer-nav|footer-app/);
  assert.doesNotMatch(css, /site-footer|footer-nav|footer-app/);
});

test("Alle Angaben unten in den Einstellungen, je genau einmal", () => {
  const about = between(settings, '<div class="settings-about">', '<p class="menu-fuss">');
  assert.match(about, /id="settings-report" class="twf-link about-link" data-fehler-melden="1">Fehler melden</);
  assert.match(about, /href="mailto:kontakt@tourelleworks\.de">kontakt@tourelleworks\.de</);
  assert.match(about, /href="https:\/\/tourelleworks\.de\/impressum\.html" target="_blank" rel="noopener">Impressum</);
  assert.match(about, /href="https:\/\/tourelleworks\.de\/datenschutz\.html" target="_blank" rel="noopener">Datenschutz</);
  assert.match(settings, /<p class="menu-fuss"><span id="settings-version" class="settings-version">/);
  // Der Abschnitt steht unter dem Konto.
  assert.ok(settings.indexOf("data-tw-konto") < settings.indexOf("settings-about"));
  assert.equal(html.match(/data-fehler-melden/g).length, 1);
  assert.equal(html.match(/impressum\.html/g).length, 1);
  assert.equal(html.match(/datenschutz\.html/g).length, 1);
  assert.doesNotMatch(html, /pwa-status/);
});

test("Auf allen Breiten sichtbar, 44 px nur bei Fingerbedienung", () => {
  // Kein Block blendet den Abschnitt oder die Version aus.
  assert.doesNotMatch(css, /\.settings-about[^{]*\{[^}]*display: none/);
  assert.doesNotMatch(css, /\.settings-version[^{]*\{[^}]*display: none/);
  assert.doesNotMatch(block(".about-link {"), /min-height/);
  const touch = block("@media (max-width: 63.99rem), (pointer: coarse) {");
  assert.match(touch, /\.about-link \{\n    min-height: 44px;\n  \}/);
});

test("Version und Text an einer Stelle", () => {
  assert.match(app, /document\.getElementById\("settings-version"\)\.textContent = text;/);
  assert.match(app, /showVersion\("v" \+ APP_VERSION\);/);
  assert.match(app, /showVersion\("v" \+ APP_VERSION \+ " ✓"\);/);
  assert.match(app, /document\.getElementById\("settings-report"\)\.textContent = t\("reportBug"\);/);
});

test("Kein Fragezeichen-Operator im neuen Code", () => {
  const added = app.slice(app.indexOf("function showVersion"), app.indexOf("// PWA"));
  assert.doesNotMatch(added, /\?\.|\?\?| \? /);
});
