// Tests für den Umzug der Spielstände auf die neue Adresse. Starten im Repo-Ordner mit: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./load-script.mjs";

const { collectMoveData, applyMoveData, nextMoveStep } =
  loadScript("move.js", ["collectMoveData", "applyMoveData", "nextMoveStep"]);

const OLD = "https://woerdle.tourelleworks.de";
const NEW = "https://wortsuchspiel.tourelleworks.de";

// Ein kleiner Ersatz für localStorage mit denselben Funktionen, die move.js benutzt.
function fakeStorage(entries) {
  const map = new Map(Object.entries(entries));
  return {
    get length() { return map.size; },
    key(index) { return Array.from(map.keys())[index]; },
    getItem(key) {
      if (map.has(key)) {
        return map.get(key);
      }
      return null;
    },
    setItem(key, value) { map.set(key, value); },
    entries() { return Object.fromEntries(map); },
  };
}

const OLD_ENTRIES = {
  "woerdle-sprache": "en",
  "woerdle-statistik-taeglich-de": JSON.stringify({ gespielt: 12, gewonnen: 10, streak: 4 }),
  "woerdle-taeglich-de": JSON.stringify({ ziel: "KOPIE", eingaben: ["RITEN", "KOPIE"], beendet: true }),
};

test("mitgenommen werden nur die Einträge des Spiels", () => {
  const storage = fakeStorage(Object.assign({ "etwas-anderes": "x" }, OLD_ENTRIES));
  // Über JSON vergleichen, weil das Objekt aus einer anderen vm-Umgebung stammt.
  assert.deepEqual(JSON.parse(JSON.stringify(collectMoveData(storage))), OLD_ENTRIES);
});

test("die neue Adresse übernimmt Spielstand, Statistik und Sprache", () => {
  const storage = fakeStorage({});
  assert.equal(applyMoveData(storage, JSON.stringify(OLD_ENTRIES)), true);
  assert.deepEqual(storage.entries(), OLD_ENTRIES);
});

test("wer unter der neuen Adresse schon gespielt hat, behält seinen Stand", () => {
  const own = { "woerdle-statistik-taeglich-de": JSON.stringify({ gespielt: 1 }) };
  const storage = fakeStorage(own);
  assert.equal(applyMoveData(storage, JSON.stringify(OLD_ENTRIES)), false);
  assert.deepEqual(storage.entries(), own);
});

test("kaputte oder fremde Daten werden nicht übernommen", () => {
  const bad = [
    "",
    "kein json",
    "[1,2]",
    "null",
    JSON.stringify({ "fremder-eintrag": "x" }),
    JSON.stringify({ "woerdle-sprache": 5 }),
    // Die Statistik liest app.js als JSON; ein kaputter Wert würde das Spiel beim Start abbrechen.
    JSON.stringify({ "woerdle-statistik-taeglich-de": "{kaputt" }),
  ];
  for (const text of bad) {
    const storage = fakeStorage({});
    assert.equal(applyMoveData(storage, text), false, text);
    assert.deepEqual(storage.entries(), {});
  }
});

test("die alte Adresse schickt immer weiter", () => {
  assert.equal(nextMoveStep(OLD, "", fakeStorage(OLD_ENTRIES)), "send");
  assert.equal(nextMoveStep(OLD, "", fakeStorage({})), "send");
});

test("die neue Adresse übernimmt, wenn Einträge mitkommen", () => {
  assert.equal(nextMoveStep(NEW, "#umzug=%7B%7D", fakeStorage({})), "receive");
});

test("die neue Adresse holt die Einträge beim ersten Direktbesuch einmal ab", () => {
  assert.equal(nextMoveStep(NEW, "", fakeStorage({})), "fetch");
  // Danach nicht noch einmal, sonst ginge jeder Besuch über die alte Adresse.
  assert.equal(nextMoveStep(NEW, "", fakeStorage({ "woerdle-umzug-gefragt": "1" })), "none");
  // Wer hier schon einen Stand hat, braucht nichts abzuholen.
  assert.equal(nextMoveStep(NEW, "", fakeStorage(OLD_ENTRIES)), "none");
});

test("lokal und unter anderen Adressen passiert nichts", () => {
  assert.equal(nextMoveStep("http://localhost:8767", "", fakeStorage({})), "none");
  assert.equal(nextMoveStep("https://woerdle.hausnr63.workers.dev", "", fakeStorage({})), "none");
});
