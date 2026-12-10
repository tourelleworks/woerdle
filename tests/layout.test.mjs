// Tests für das Layout am PC und am Handy (2.25). Starten im Repo-Ordner mit: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const css = source("style.css");
const html = source("index.html");

// Liefert Inhalt, Anfang und Ende eines @media-Blocks (Klammern gezählt).
function block(head) {
  const start = css.indexOf(head);
  assert.ok(start >= 0, "Block fehlt: " + head);
  let depth = 0;
  for (let i = start; i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}") {
      depth--;
      if (depth === 0) return { body: css.slice(start, i + 1), start, end: i + 1 };
    }
  }
  throw new Error("Block nicht geschlossen: " + head);
}

test("Zoom erlaubt, Seite bis unter die Notch", () => {
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1\.0, viewport-fit=cover" \/>/);
  assert.doesNotMatch(html, /user-scalable=no|maximum-scale/);
  // Doppeltipp-Zoom bleibt trotzdem aus.
  assert.match(css, /body \{ touch-action: manipulation; \}/);
});

test("Notch-Abstände oben, seitlich und unten", () => {
  assert.match(css, /\.app-header \{\n  padding-top: max\(12px, env\(safe-area-inset-top\)\);/);
  assert.match(css, /main \{\n  padding-bottom: max\(8px, env\(safe-area-inset-bottom\)\);/);
  assert.match(css, /\.meldung \{\n  top: calc\(54px \+ max\(12px, env\(safe-area-inset-top\)\)\);/);
  assert.match(css, /\.kopf-links \{\n  left: max\(10px, env\(safe-area-inset-left\)\);/);
  assert.match(css, /\.kopf-knoepfe \{\n  right: max\(10px, env\(safe-area-inset-right\)\);/);
  assert.match(css, /main \{[^}]*padding-left: max\(8px, env\(safe-area-inset-left\)\);/);
  // Kopfknöpfe rücken mit dem Notch-Abstand nach unten, auf Höhe des Titels.
  assert.match(css, /top: calc\(50% \+ \(max\(12px, env\(safe-area-inset-top\)\) - 12px\) \/ 2\);/);
  assert.match(css, /body \.tw-konto-banner \{\n  bottom: max\(12px, env\(safe-area-inset-bottom\)\);/);
});

test("PC ab 64rem: Felder 80 px, Tastatur 650 px, Kopfknöpfe über der Tastatur", () => {
  const desk = block("@media (min-width: 64rem) {");
  assert.match(desk.body, /:root \{ --cell-max: 80px; \}/);
  assert.match(desk.body, /\.tastatur \{\n    max-width: 650px;/);
  assert.match(desk.body, /left: max\(10px, calc\(50% - 325px\)\);/);
  assert.match(desk.body, /right: max\(10px, calc\(50% - 325px\)\);/);
  // Die Notch-Regeln stehen davor, sonst überschrieben sie die Lage der Kopfknöpfe.
  assert.ok(css.indexOf("/* ---- Notch und Home-Leiste (2.25)") < desk.start);
});

test("Fingerbedienung 44 px am Dateiende", () => {
  const touch = block("@media (max-width: 63.99rem), (pointer: coarse) {");
  const rest = css.slice(touch.end).trim();
  // Danach folgt nur noch der kleine Block für ganz schmale Handys.
  assert.ok(rest.startsWith("@media (max-width: 360px) {"), "Touch-Block steht (fast) zuletzt");
  // Danach nur noch Kopfzeilen-Feinheiten für schmale Handys, keine Tippgrößen.
  // (nur Eigenschaften am Zeilenanfang, nicht die Bedingungen der @media-Köpfe)
  assert.doesNotMatch(rest, /\n\s+(min-height|min-width|height):/);
  assert.match(rest, /@media \(max-width: 400px\) \{\n  \.logo \{ display: none; \}/);
  assert.match(touch.body, /\.taste \{\n    height: clamp\(44px, 6\.5dvh, 52px\);/);
  assert.match(touch.body, /\.kopf-knopf \{\n    min-width: 44px;\n    min-height: 44px;/);
  assert.match(touch.body, /\.sprache-knopf::after \{/);
  assert.match(touch.body, /\.modus-knopf \{\n    min-height: 44px;/);
  assert.match(touch.body, /\.stats-schliessen \{[^}]*min-height: 44px;/);
  assert.match(touch.body, /\.menu-eintrag,\n  \.stats-aktion \{\n    min-height: 44px;/);
  assert.match(touch.body, /body \.twf-buttons button,\n  body \.twf-form \.twf-check \{\n    min-height: 44px;/);
});

test("Version und Cache hochgezählt", () => {
  assert.match(source("app.js"), /const APP_VERSION = "2.29";/);
  assert.match(source("service-worker.js"), /const CACHE_VERSION = "woerdle-v42";/);
});

// 2.29: Am iPhone (App vom Home-Bildschirm) war 100dvh zeitweise größer als der Bildschirm, die Tastatur
// rutschte unten heraus. Der Body hängt darum an allen vier Fensterrändern statt an einer Höhe.
test("Body füllt das Fenster ohne dvh-Höhe", () => {
  assert.match(css, /body \{\n  position: fixed;\n  inset: 0;\n  height: auto;/);
  assert.doesNotMatch(css, /body \{ height: 100dvh;/);
});
