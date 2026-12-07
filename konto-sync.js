// TourelleWorks-Konto in den öffentlichen Spielen: sichert den Spielstand freiwillig im Konto.
//
// Vorlage: repos_projekte/konto/client/konto-sync.js. In jedem Spiel liegt eine unveränderte Kopie;
// eingestellt wird alles über das <script>-Tag, damit die Datei überall gleich bleibt:
//   <script src="konto-sync.js" data-app="wortsuchspiel" data-prefixes="woerdle-" data-skip="woerdle-umzug-gefragt"></script>
//   data-app       Kennung der App im Konto (PUBLIC_APPS in konto/worker/session.js)
//   data-prefixes  Welche localStorage-Schlüssel zum Spielstand gehören (Anfänge, mit Komma getrennt)
//   data-skip      Ausnahmen davon, die auf dem Gerät bleiben (z. B. Sitzplätze in Mehrspieler-Räumen)
// Das Skript muss als normales Skript VOR dem Spiel geladen werden: Es merkt sich den Stand, bevor
// das Spiel beim Start etwas schreibt.
//
// Das Skript lädt auch das Konto-Menü (menu.js vom Konto): Ein Element mit data-tw-konto-menu, etwa ein
// Knopf in der Kopfzeile, wird zum Konto-Knopf mit kleinem Menü und Konto-Fenster über dem Spiel.
//
// Ins Spiel kommt die Anzeige über ein leeres Element mit dem Attribut data-tw-konto, z. B. in den
// Einstellungen. Es wird von selbst gefüllt, auch wenn das Spiel es erst später erzeugt.
// data-button-class am Element nennt die Knopf-Klasse des Spiels (sonst sehen die Knöpfe schlicht aus).
// Lokal (nicht unter tourelleworks.de) spricht das Skript mit dem Konto auf http://localhost:8777.
//
// So läuft der Abgleich:
//  - Ohne Konto passiert nichts; das Spiel speichert wie immer nur auf dem Gerät.
//  - Angemeldet: Beim Start wird der Stand im Konto gelesen. Neues Gerät ohne Stand → Stand aus dem
//    Konto laden. Konto leer → Stand vom Gerät hochladen. Beide verschieden → die Person entscheidet.
//  - Danach wird alle 30 Sekunden und beim Verlassen der Seite gesichert, wenn sich etwas geändert hat.
//  - Jede Sicherung nennt die Version, auf der sie beruht. Hat ein anderes Gerät inzwischen etwas
//    Neueres gesichert, überschreibt nichts etwas, sondern die Person wird gefragt.
(function () {
  "use strict";

  const script = document.currentScript;
  const APP_ID = script.dataset.app || "";
  const PREFIXES = listOf(script.dataset.prefixes);
  const SKIP = listOf(script.dataset.skip);
  const META_KEY = "tw-konto." + APP_ID;
  const SAVE_EVERY_MS = 30 * 1000;
  // Beim Verlassen der Seite schickt der Browser nur kleine Anfragen sicher noch los (keepalive, 64 KB).
  const KEEPALIVE_LIMIT = 60 * 1024;

  function listOf(text) {
    if (typeof text !== "string") {
      return [];
    }
    return text.split(",").map((part) => part.trim()).filter((part) => part !== "");
  }

  function kontoOrigin() {
    const host = location.hostname;
    if (host === "tourelleworks.de" || host.endsWith(".tourelleworks.de")) {
      return "https://konto.tourelleworks.de";
    }
    // Lokal: das Konto aus `npm run dev` im Konto-Repo. Zum Testen mit einem anderen Konto (z. B. der
    // Testkonfiguration mit Postausgang) die Adresse in localStorage unter "tw-konto.dev" eintragen.
    // Live gilt das nie: Dort steht oben immer die feste Adresse.
    let devOrigin = null;
    try {
      devOrigin = localStorage.getItem("tw-konto.dev");
    } catch (error) {
      devOrigin = null;
    }
    if (typeof devOrigin === "string" && /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/.test(devOrigin)) {
      return devOrigin;
    }
    return "http://localhost:8777";
  }
  const KONTO = kontoOrigin();

  // ---------- Stand auf dem Gerät ----------

  function belongs(key) {
    if (key === null || key.startsWith("tw-konto.")) {
      return false;
    }
    if (SKIP.some((prefix) => key.startsWith(prefix))) {
      return false;
    }
    return PREFIXES.some((prefix) => key.startsWith(prefix));
  }

  function ownKeys() {
    const keys = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (belongs(key)) {
          keys.push(key);
        }
      }
    } catch (error) {
      return [];
    }
    return keys.sort();
  }

  // Der Stand als Text mit sortierten Schlüsseln: Gleicher Stand ergibt immer denselben Text.
  function collect() {
    const data = {};
    for (const key of ownKeys()) {
      data[key] = localStorage.getItem(key);
    }
    return JSON.stringify(data);
  }

  // Kurzer Fingerabdruck eines Textes (cyrb53). Er dient nur zum Vergleichen, nicht als Schutz.
  function fingerprint(text) {
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }

  // Ersetzt den Stand auf dem Gerät durch den aus dem Konto.
  // Spielt einen Stand aus dem Konto ein. Erst prüfen, dann schreiben, zuletzt Übriges entfernen:
  // Ist der Stand kaputt oder der Speicher voll, bleibt der bisherige Stand auf dem Gerät erhalten.
  function applyRemote(dataText) {
    let data = null;
    try {
      data = JSON.parse(dataText);
    } catch (error) {
      return false;
    }
    if (data === null || typeof data !== "object" || Array.isArray(data)) {
      return false;
    }
    const incoming = Object.entries(data).filter((entry) => belongs(entry[0]) && typeof entry[1] === "string");
    const before = collect();
    try {
      for (const [key, value] of incoming) {
        localStorage.setItem(key, value);
      }
    } catch (error) {
      restore(before);
      return false;
    }
    const keep = new Set(incoming.map((entry) => entry[0]));
    for (const key of ownKeys()) {
      if (!keep.has(key)) {
        localStorage.removeItem(key);
      }
    }
    return true;
  }

  // Den Stand von vorher zurückholen, falls das Einspielen mittendrin scheitert.
  function restore(beforeText) {
    const before = JSON.parse(beforeText);
    for (const key of ownKeys()) {
      if (!(key in before)) {
        localStorage.removeItem(key);
      }
    }
    for (const [key, value] of Object.entries(before)) {
      try {
        localStorage.setItem(key, value);
      } catch (error) {
        // Mehr lässt sich hier nicht retten; der Rest bleibt, wie er ist.
      }
    }
  }

  // Was beim letzten Abgleich galt: { person, version, hash, savedAt }.
  function readMeta() {
    try {
      const meta = JSON.parse(localStorage.getItem(META_KEY));
      if (meta !== null && typeof meta === "object") {
        return meta;
      }
    } catch (error) {
      return null;
    }
    return null;
  }

  function writeMeta(meta) {
    try {
      localStorage.setItem(META_KEY, JSON.stringify(meta));
    } catch (error) {
      // Voller Speicher: Dann gleicht das nächste Mal eben neu ab.
    }
  }

  // ---------- Entscheidung beim Start ----------

  // Reine Entscheidung ohne Seiteneffekte (so lässt sie sich testen).
  // local: Stand auf dem Gerät als Text, meta: letzter Abgleich, personId, remote: { data, version } | null.
  // Antwort: "upload", "download", "same" (nur merken), "keep" (nichts zu tun) oder "ask".
  function decide(local, meta, personId, remote) {
    const localEmpty = local === "{}";
    const localHash = fingerprint(local);
    const known = meta !== null && meta.person === personId;
    if (remote === null) {
      if (localEmpty) {
        return "keep";
      }
      return "upload";
    }
    if (remote.data === local) {
      return "same";
    }
    if (!known) {
      // Erster Abgleich auf diesem Gerät (oder ein anderes Konto): Leeres Gerät bekommt den Stand
      // aus dem Konto, sonst wird gefragt.
      if (localEmpty) {
        return "download";
      }
      return "ask";
    }
    const localChanged = localHash !== meta.hash;
    const remoteChanged = remote.version !== meta.version;
    if (!remoteChanged) {
      if (localChanged) {
        return "upload";
      }
      return "keep";
    }
    if (!localChanged) {
      return "download";
    }
    return "ask";
  }

  // ---------- Zustand und Anzeige ----------

  // phase: "loading" | "offline" | "signedOut" | "synced" | "conflict" | "off"
  const state = { phase: "loading", person: null, savedAt: 0, remote: null, message: "", busy: false };
  // Der Stand vom Laden der Seite, bevor das Spiel selbst etwas schreibt.
  const startLocal = collect();

  function set(changes) {
    Object.assign(state, changes);
    renderAll();
  }

  async function request(method, body, keepalive) {
    const init = { method: method, credentials: "include", cache: "no-store" };
    if (body !== undefined) {
      // Als einfacher Text, damit der Browser nicht vorab beim Konto anfragt (siehe konto/worker/index.js).
      init.body = body;
      init.keepalive = keepalive === true && body.length < KEEPALIVE_LIMIT;
    }
    const response = await fetch(KONTO + "/api/saves/" + APP_ID, init);
    let data = {};
    try {
      data = await response.json();
    } catch (error) {
      data = {};
    }
    return { status: response.status, data: data };
  }

  async function start() {
    if (APP_ID === "" || PREFIXES.length === 0 || typeof fetch !== "function") {
      set({ phase: "off" });
      return;
    }
    let answer;
    try {
      answer = await request("GET");
    } catch (error) {
      set({ phase: "offline" });
      return;
    }
    if (answer.status !== 200) {
      set({ phase: "offline" });
      return;
    }
    if (answer.data.person === null) {
      set({ phase: "signedOut", person: null });
      return;
    }
    const person = answer.data.person;
    const remote = answer.data.save;
    const meta = readMeta();
    // Hat das Spiel seit dem Laden schon geschrieben, zählt trotzdem der Stand vom Laden: Nur der
    // sagt, ob auf diesem Gerät seit dem letzten Abgleich wirklich gespielt wurde.
    const choice = decide(startLocal, meta, person.id, remote);
    if (choice === "download") {
      if (applyRemote(remote.data)) {
        writeMeta({ person: person.id, version: remote.version, hash: fingerprint(remote.data), savedAt: remote.updatedAt });
        location.reload();
        return;
      }
    }
    if (choice === "same") {
      writeMeta({ person: person.id, version: remote.version, hash: fingerprint(remote.data), savedAt: remote.updatedAt });
    }
    if (choice === "ask") {
      set({ phase: "conflict", person: person, remote: remote });
      return;
    }
    let savedAt = 0;
    if (remote !== null) {
      savedAt = remote.updatedAt;
    }
    if (choice === "keep" && meta !== null && meta.person === person.id && typeof meta.savedAt === "number") {
      savedAt = meta.savedAt;
    }
    if (choice === "upload" && remote === null) {
      // Im Konto liegt nichts (mehr): neu beginnen, auch wenn dieses Gerät eine alte Version kennt.
      writeMeta({ person: person.id, version: 0, hash: "", savedAt: 0 });
    }
    set({ phase: "synced", person: person, savedAt: savedAt });
    if (choice === "upload") {
      await upload(false);
    }
    startTimers();
  }

  // Sichert den Stand, wenn er sich seit dem letzten Abgleich geändert hat. force: auch ohne Änderung.
  async function upload(leaving, force) {
    if (state.phase !== "synced" || state.busy) {
      return;
    }
    const local = collect();
    const hash = fingerprint(local);
    const meta = readMeta();
    let base = 0;
    if (meta !== null && meta.person === state.person.id) {
      base = meta.version;
      if (meta.hash === hash && force !== true) {
        return;
      }
    }
    // Auch beim Verlassen: Sonst könnten zwei Sicherungen gleichzeitig unterwegs sein, und die zweite
    // bekäme wegen derselben Ausgangsversion eine Konflikt-Absage.
    state.busy = true;
    let answer;
    try {
      answer = await request("POST", JSON.stringify({ data: local, base: base }), leaving);
    } catch (error) {
      state.busy = false;
      if (!leaving) {
        set({ message: "Gerade keine Verbindung zum Konto. Es wird später gesichert." });
      }
      return;
    }
    state.busy = false;
    if (answer.status === 200) {
      writeMeta({ person: state.person.id, version: answer.data.version, hash: hash, savedAt: answer.data.updatedAt });
      set({ savedAt: answer.data.updatedAt, message: "" });
      return;
    }
    if (answer.status === 409 && answer.data.save) {
      set({ phase: "conflict", remote: answer.data.save });
      return;
    }
    if (answer.status === 401) {
      set({ phase: "signedOut", person: null });
      return;
    }
    set({ message: answer.data.error || "Sichern hat nicht geklappt. Es wird später noch einmal versucht." });
  }

  // Bei zwei verschiedenen Ständen: den aus dem Konto laden …
  function takeRemote() {
    const remote = state.remote;
    if (remote === null || !applyRemote(remote.data)) {
      return;
    }
    writeMeta({ person: state.person.id, version: remote.version, hash: fingerprint(remote.data), savedAt: remote.updatedAt });
    location.reload();
  }

  // … oder den vom Gerät behalten und ins Konto schreiben.
  async function keepLocal() {
    const remote = state.remote;
    writeMeta({ person: state.person.id, version: remote.version, hash: "", savedAt: remote.updatedAt });
    set({ phase: "synced", remote: null });
    await upload(false, true);
    startTimers();
  }

  // Regelmäßig sichern und beim Verlassen der Seite. Läuft nur einmal an, auch wenn erst eine
  // Entscheidung zwischen zwei Ständen nötig war.
  let timersRunning = false;
  function startTimers() {
    if (timersRunning) {
      return;
    }
    timersRunning = true;
    setInterval(() => upload(false), SAVE_EVERY_MS);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        upload(true);
      }
    });
    window.addEventListener("pagehide", () => upload(true));
  }

  function loginUrl() {
    return KONTO + "/?zurueck=" + encodeURIComponent(location.href.split("#")[0]);
  }

  function ago(timestamp) {
    if (!timestamp) {
      return "";
    }
    const minutes = Math.round((Date.now() - timestamp) / 60000);
    if (minutes < 1) {
      return "gerade eben";
    }
    // Ausgeschrieben statt „Min.“/„Std.“: Der Satz endet danach mit einem Punkt, sonst stünden zwei da.
    if (minutes === 1) {
      return "vor einer Minute";
    }
    if (minutes < 60) {
      return "vor " + minutes + " Minuten";
    }
    const hours = Math.round(minutes / 60);
    if (hours === 1) {
      return "vor einer Stunde";
    }
    if (hours < 24) {
      return "vor " + hours + " Stunden";
    }
    return "am " + new Date(timestamp).toLocaleDateString("de-DE");
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text) {
      node.textContent = text;
    }
    return node;
  }

  function button(label, onClick, mount, kind) {
    const node = el("button", (mount.dataset.buttonClass || "tw-konto__button") + (kind ? " " + kind : ""), label);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  }

  // view: welche Ansicht das Konto-Fenster zeigen soll. Ist das Konto-Menü (menu.js vom Konto) auf der
  // Seite, öffnet sich das Fenster direkt im Spiel; sonst geht der Link wie früher auf die Konto-Seite.
  function link(label, href, mount, view) {
    const node = el("a", mount.dataset.buttonClass || "tw-konto__button", label);
    node.href = href;
    node.addEventListener("click", (event) => {
      if (window.TwKontoMenu && typeof window.TwKontoMenu.open === "function") {
        event.preventDefault();
        window.TwKontoMenu.open(view);
      }
    });
    return node;
  }

  // Füllt ein Element mit data-tw-konto mit dem aktuellen Stand.
  function render(mount) {
    const parts = [];
    const actions = el("div", "tw-konto__actions");
    if (state.phase === "off") {
      mount.replaceChildren();
      return;
    }
    parts.push(el("p", "tw-konto__title", "TourelleWorks-Konto"));
    if (state.phase === "loading") {
      parts.push(el("p", "tw-konto__text", "Wird geprüft …"));
    } else if (state.phase === "offline") {
      parts.push(el("p", "tw-konto__text", "Das Konto ist gerade nicht erreichbar. Dein Stand bleibt auf diesem Gerät."));
    } else if (state.phase === "signedOut") {
      parts.push(el("p", "tw-konto__text", "Freiwillig: Mit einem kostenlosen Konto bleibt dein Spielstand erhalten, auch auf anderen Geräten und wenn du die App löschst."));
      actions.append(link("Anmelden oder Konto anlegen", loginUrl(), mount, "anmelden"));
    } else if (state.phase === "conflict") {
      parts.push(el("p", "tw-konto__text", conflictText()));
      actions.append(button("Stand aus dem Konto laden", takeRemote, mount), button("Stand von diesem Gerät behalten", keepLocal, mount));
    } else {
      let line = "Angemeldet als " + state.person.name + ".";
      if (state.savedAt) {
        line += " Gesichert " + ago(state.savedAt) + ".";
      }
      parts.push(el("p", "tw-konto__text", line));
      actions.append(button("Jetzt sichern", () => upload(false, true), mount), link("Konto verwalten", KONTO + "/", mount, "konto"));
    }
    if (actions.childElementCount > 0) {
      parts.push(actions);
    }
    if (state.message) {
      parts.push(el("p", "tw-konto__note", state.message));
    }
    mount.classList.add("tw-konto");
    mount.replaceChildren(...parts);
  }

  function conflictText() {
    let when = "";
    if (state.remote && state.remote.updatedAt) {
      when = " (gesichert " + ago(state.remote.updatedAt);
      if (state.remote.device) {
        when += ", " + state.remote.device;
      }
      when += ")";
    }
    return "Im Konto liegt ein anderer Spielstand" + when + " als auf diesem Gerät. Welchen willst du behalten? Der andere wird ersetzt.";
  }

  // Bei zwei verschiedenen Ständen erscheint zusätzlich ein Hinweis am unteren Rand, damit die Frage
  // nicht in den Einstellungen versteckt bleibt.
  let banner = null;
  function renderBanner() {
    if (state.phase !== "conflict") {
      if (banner !== null) {
        banner.remove();
        banner = null;
      }
      return;
    }
    if (banner === null) {
      banner = el("div", "tw-konto-banner");
      banner.setAttribute("role", "dialog");
      banner.setAttribute("aria-label", "Spielstand wählen");
      banner.dataset.twKonto = "";
      document.body.append(banner);
    }
  }

  function renderAll() {
    if (document.body === null) {
      return;
    }
    renderBanner();
    for (const mount of document.querySelectorAll("[data-tw-konto]")) {
      render(mount);
    }
  }

  // Schlichtes Aussehen, das die Farben des Spiels übernimmt (currentColor, inherit).
  function addStyle() {
    const style = document.createElement("style");
    style.textContent = ".tw-konto{display:grid;gap:8px;text-align:left}"
      + ".tw-konto__title{margin:0;font-weight:700}"
      + ".tw-konto__text,.tw-konto__note{margin:0;line-height:1.4}"
      + ".tw-konto__note{opacity:.8;font-size:.9em}"
      + ".tw-konto__actions{display:flex;flex-wrap:wrap;gap:8px}"
      + ".tw-konto__actions a{text-decoration:none}"
      + ".tw-konto__button{font:inherit;color:inherit;background:transparent;border:1px solid currentColor;border-radius:10px;"
      + "padding:8px 14px;min-height:44px;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center}"
      + ".tw-konto-banner{position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483000;max-width:520px;margin:0 auto;"
      + "padding:14px 16px;border-radius:14px;background:#1b2233;color:#f4f5f8;box-shadow:0 8px 30px rgba(0,0,0,.45)}";
    document.head.append(style);
  }

  // Das Konto-Menü (Knopf, Menü, Konto-Fenster) kommt vom Konto selbst. Das Spiel muss es nicht
  // eigens einbinden; es braucht nur einen Knopf mit data-tw-konto-menu und in seiner CSP die
  // Konto-Adresse bei script-src, connect-src und frame-src.
  function loadMenu() {
    if (window.TwKontoMenu || document.querySelector("script[data-tw-konto-menu-script]")) {
      return;
    }
    const menuScript = document.createElement("script");
    menuScript.src = KONTO + "/menu.js";
    menuScript.defer = true;
    menuScript.dataset.twKontoMenuScript = "";
    document.head.append(menuScript);
  }

  function init() {
    addStyle();
    if (APP_ID !== "") {
      loadMenu();
    }
    renderAll();
    // Spiele bauen ihre Einstellungen oft erst beim Öffnen: neue Elemente mit data-tw-konto gleich füllen.
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType !== 1) {
            continue;
          }
          if (node.hasAttribute("data-tw-konto") && node.childElementCount === 0) {
            render(node);
          }
          for (const inner of node.querySelectorAll("[data-tw-konto]")) {
            if (inner.childElementCount === 0) {
              render(inner);
            }
          }
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
  start();

  // Für Tests und für Spiele, die nach einem eigenen Speichern sofort sichern wollen.
  // applyRemote steht hier nur für die Tests; die Seite darf ihren eigenen Speicher ohnehin beschreiben.
  window.TwKonto = { decide: decide, fingerprint: fingerprint, applyRemote: applyRemote, saveNow: () => upload(false, true) };
})();
