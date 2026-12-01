// ============================================================
// Umzug der Adresse (v2.21): woerdle.tourelleworks.de -> wortsuchspiel.tourelleworks.de
//
// Spielstände und Statistik liegen im localStorage des Browsers, und der gehört fest zu einer
// Adresse. Unter der neuen Adresse wäre deshalb alles leer. Darum bleibt die alte Adresse bestehen
// und leitet nur weiter: Sie hängt ihre gespeicherten Einträge an die neue Adresse an, und die
// neue übernimmt sie beim ersten Besuch.
//
// Die Einträge stehen hinter dem # der Adresse. Diesen Teil schickt der Browser nicht an den
// Server, die Daten verlassen das Gerät also weiterhin nicht.
//
// Diese Datei muss vor app.js geladen werden: app.js liest den Spielstand gleich beim Start.
// ============================================================

const OLD_HOST = "woerdle.tourelleworks.de";
const NEW_ORIGIN = "https://wortsuchspiel.tourelleworks.de";
const MOVE_MARK = "#umzug=";
// Alle Einträge des Spiels beginnen so. Der Name stammt aus der Zeit als „Wördle“ und bleibt,
// damit vorhandene Spielstände weiter gefunden werden.
const STORAGE_PREFIX = "woerdle-";
// Diese Einträge liest app.js als JSON. Ein kaputter Wert würde das Spiel beim Start abbrechen.
const JSON_PREFIXES = ["woerdle-taeglich-", "woerdle-statistik"];

function startsWithAny(key, prefixes) {
  for (const prefix of prefixes) {
    if (key.startsWith(prefix)) {
      return true;
    }
  }
  return false;
}

// Alle Einträge des Spiels als einfaches Objekt (Name -> Wert).
function collectMoveData(storage) {
  const data = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key.startsWith(STORAGE_PREFIX)) {
      data[key] = storage.getItem(key);
    }
  }
  return data;
}

// Gibt es hier schon einen Spielstand oder eine Statistik?
function hasGameData(storage) {
  for (let i = 0; i < storage.length; i++) {
    if (startsWithAny(storage.key(i), JSON_PREFIXES)) {
      return true;
    }
  }
  return false;
}

// Prüft den mitgebrachten Text und gibt die Einträge zurück, oder null, wenn etwas nicht stimmt.
// Die Adresse kann jeder von Hand ändern, darum wird nichts ungeprüft übernommen.
function parseMoveData(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return null;
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    return null;
  }
  for (const key of Object.keys(data)) {
    if (!key.startsWith(STORAGE_PREFIX) || typeof data[key] !== "string") {
      return null;
    }
    if (startsWithAny(key, JSON_PREFIXES)) {
      try {
        JSON.parse(data[key]);
      } catch (error) {
        return null;
      }
    }
  }
  return data;
}

// Übernimmt die mitgebrachten Einträge. Gibt true zurück, wenn etwas übernommen wurde.
function applyMoveData(storage, text) {
  // Wer unter der neuen Adresse schon gespielt hat, behält seinen Stand. Sonst würde ein alter
  // Link oder ein Lesezeichen den neueren Stand mit dem älteren überschreiben.
  if (hasGameData(storage)) {
    return false;
  }
  const data = parseMoveData(text);
  if (data === null) {
    return false;
  }
  for (const key of Object.keys(data)) {
    storage.setItem(key, data[key]);
  }
  return true;
}

function runMove() {
  if (location.hostname === OLD_HOST) {
    // Seite ausblenden, damit das alte Spielfeld bis zur Weiterleitung nicht kurz aufblitzt.
    document.documentElement.hidden = true;
    const data = JSON.stringify(collectMoveData(localStorage));
    // replace statt assign: Der Zurück-Knopf soll nicht wieder auf der alten Adresse landen.
    location.replace(NEW_ORIGIN + "/" + MOVE_MARK + encodeURIComponent(data));
    return;
  }
  if (location.hash.startsWith(MOVE_MARK)) {
    let text = "";
    try {
      text = decodeURIComponent(location.hash.slice(MOVE_MARK.length));
    } catch (error) {
      // Kaputt kodierte Adresse: nichts übernehmen, das Spiel startet einfach leer.
    }
    applyMoveData(localStorage, text);
    // Den Anhang aus der Adresszeile nehmen, damit er nicht in Lesezeichen oder geteilten Links landet.
    history.replaceState(null, "", location.pathname + location.search);
  }
}

// In den Tests gibt es keine Seite, dort werden nur die Funktionen oben geprüft.
if (typeof location !== "undefined") {
  runMove();
}
