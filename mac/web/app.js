"use strict";
/* Magic Collectie — zelfstandige app.
   Data staat lokaal in IndexedDB op dit apparaat.
   Optioneel: draait de app vanaf de eigen server (server.py),
   dan synchroniseert hij via /api/collection op die server. */
const APP_VERSIE = "1.3.0";
const $ = (s) => document.querySelector(s);
const eur = (v) => v == null ? "geen prijs" :
  "€" + Number(v).toLocaleString("nl-NL", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const artUrl = (id, formaat) =>
  `https://cards.scryfall.io/${formaat}/front/${id[0]}/${id[1]}/${id}.jpg`;

let rows = [];
let updatedAt = 0;
let syncServer = false;
let toonAantal = 60;
let actiefKleur = "";
let gefilterd = [];

/* ---------- IndexedDB ---------- */
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("magic-collectie", 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("rows", {keyPath: "key"});
      req.result.createObjectStore("meta", {keyPath: "naam"});
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function dbLees() {
  const db = await openDb();
  const lees = (store) => new Promise((res, rej) => {
    const r = db.transaction(store).objectStore(store).getAll();
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const [alleRows, meta] = [await lees("rows"), await lees("meta")];
  db.close();
  return {rows: alleRows, meta: Object.fromEntries(meta.map((m) => [m.naam, m.waarde]))};
}
async function dbSchrijf() {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(["rows", "meta"], "readwrite");
    const store = tx.objectStore("rows");
    store.clear();
    for (const r of rows) store.put(r);
    tx.objectStore("meta").put({naam: "updatedAt", waarde: updatedAt});
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
  });
  db.close();
}

/* ---------- Sync via eigen server (optioneel) ---------- */
let syncTimer = null;
async function syncProbeer() {
  if (!/^https?:$/.test(location.protocol)) return;
  try {
    const res = await fetch("api/collection", {cache: "no-store"});
    if (!res.ok) return;
    const data = await res.json();
    syncServer = true;
    if (data.updatedAt > updatedAt && Array.isArray(data.rows) && data.rows.length) {
      rows = data.rows; updatedAt = data.updatedAt;
      await dbSchrijf(); verversAlles();
      toast("Collectie gesynchroniseerd vanaf je eigen server");
    } else if (updatedAt > (data.updatedAt || 0)) {
      await syncPush();
    }
    syncStatus();
  } catch (e) { /* geen server: lokale modus */ }
}
async function syncPush() {
  if (!syncServer) return;
  try {
    await fetch("api/collection", {
      method: "PUT", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({updatedAt, rows}),
    });
    syncStatus();
  } catch (e) { syncStatus("Server niet bereikbaar; wijzigingen staan veilig op dit apparaat."); }
}
function syncStatus(extra) {
  const el = $("#sync-status");
  if (!el) return;
  el.textContent = extra || (syncServer
    ? "Verbonden met je eigen server: wijzigingen synchroniseren automatisch."
    : "Lokale modus: synchroniseer via CSV export/import, of draai de app vanaf je eigen server.");
}
async function bewaar() {
  updatedAt = Date.now();
  await dbSchrijf();
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncPush, 800);
}

/* ---------- Start ---------- */
async function start() {
  const lokaal = await dbLees();
  if (lokaal.rows.length) {
    rows = lokaal.rows; updatedAt = lokaal.meta.updatedAt || 0;
  } else if (window.MAGIC_SEED) {
    rows = window.MAGIC_SEED.rows; updatedAt = Date.now();
    await dbSchrijf();
  }
  bouwSetFilter();
  verversAlles();
  $("#versie-info").textContent =
    `Versie ${APP_VERSIE} · startdata van ${window.MAGIC_SEED?.seedDate || "onbekend"}`;
  syncStatus();
  icloudStatus();
  syncProbeer();
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}
function totalen() {
  return {
    kaarten: rows.reduce((s, r) => s + r.qty, 0),
    uniek: new Set(rows.map((r) => r.name)).size,
    sets: new Set(rows.map((r) => r.set)).size,
    waarde: rows.reduce((s, r) => s + (r.price || 0) * r.qty, 0),
    zonderPrijs: rows.filter((r) => r.price == null).reduce((s, r) => s + r.qty, 0),
  };
}
function verversAlles() {
  const t = totalen();
  $("#subtitle").textContent =
    `${t.kaarten.toLocaleString("nl-NL")} kaarten · ${eur(t.waarde)}`;
  pasFiltersToe();
  bouwDashboard();
  if (typeof tekenExplore === "function") tekenExplore();
}

/* ---------- Collectie ---------- */
function bouwSetFilter() {
  const sets = [...new Map(rows.map((r) => [r.set, r.setName])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1]));
  $("#filter-set").innerHTML = '<option value="">Alle sets</option>' +
    sets.map(([code, naam]) => `<option value="${esc(code)}">${esc(naam)} (${esc(code.toUpperCase())})</option>`).join("");
}
function pasFiltersToe() {
  const zoek = $("#zoek").value.trim().toLowerCase();
  const set = $("#filter-set").value;
  const rarity = $("#filter-rarity").value;
  const alleenFoil = $("#filter-foil").checked;
  const sorteer = $("#sorteer").value;
  gefilterd = rows.filter((r) => {
    if (zoek && !r.name.toLowerCase().includes(zoek)) return false;
    if (set && r.set !== set) return false;
    if (rarity && r.rarity !== rarity) return false;
    if (alleenFoil && r.foil === "normal") return false;
    if (actiefKleur === "C" && (r.colors || []).length) return false;
    if (actiefKleur === "M" && (r.colors || []).length < 2) return false;
    if (actiefKleur && !"CM".includes(actiefKleur) && !(r.colors || []).includes(actiefKleur)) return false;
    return true;
  });
  const sleutel = {
    waarde: (r) => -(r.price || 0) * r.qty,
    naam: (r) => r.name.toLowerCase(),
    set: (r) => r.setName.toLowerCase() + r.name.toLowerCase(),
    aantal: (r) => -r.qty,
  }[sorteer];
  gefilterd.sort((a, b) => sleutel(a) < sleutel(b) ? -1 : sleutel(a) > sleutel(b) ? 1 : 0);
  toonAantal = 60;
  tekenGrid();
}
function kaartHtml(r) {
  const foil = r.foil !== "normal" ? `<span class="badge foil">${esc(r.foil)}</span>` : "";
  const aantal = r.qty > 1 ? `<span class="badge">${r.qty}×</span>` : "";
  return `<div class="kaart" data-key="${esc(r.key)}" role="button" tabindex="0" aria-label="${esc(r.name)} openen">
    <button class="kaart-verwijder" data-verwijder-key="${esc(r.key)}" aria-label="${esc(r.name)} verwijderen uit collectie" title="Verwijderen uit collectie">✕</button>
    <img loading="lazy" src="${artUrl(r.id, "small")}" alt="${esc(r.name)}">
    <div class="info"><div class="naam">${esc(r.name)}${aantal}${foil}</div>
    <div class="meta">${esc(r.setName)} · #${esc(r.num)} · ${esc(r.rarity)}</div>
    <div class="prijs">${eur(r.price)}${r.qty > 1 && r.price != null ? ` <span class="meta">(${eur(r.price * r.qty)} totaal)</span>` : ""}</div></div>
  </div>`;
}
function tekenGrid() {
  const zichtbaar = gefilterd.slice(0, toonAantal);
  $("#grid").innerHTML = zichtbaar.map(kaartHtml).join("");
  $("#leeg").hidden = gefilterd.length > 0;
  $("#meer-laden").hidden = gefilterd.length <= toonAantal;
  const kaarten = gefilterd.reduce((s, r) => s + r.qty, 0);
  $("#resultaat-telling").textContent =
    `${gefilterd.length.toLocaleString("nl-NL")} printings · ${kaarten.toLocaleString("nl-NL")} kaarten`;
  document.querySelectorAll("#grid .kaart").forEach((el) => {
    el.addEventListener("click", () => openDetail(el.dataset.key));
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDetail(el.dataset.key); }
    });
  });
  document.querySelectorAll("#grid [data-verwijder-key]").forEach((el) =>
    el.addEventListener("click", (e) => {
      e.stopPropagation(); verwijderKaart(el.dataset.verwijderKey);
    }));
}

/* Kaart verwijderen uit de collectie, altijd met bevestiging zodat een
   misklik niets weghaalt. Gebruikt door het raster en het kaartdetail. */
async function verwijderKaart(key) {
  const r = rows.find((x) => x.key === key);
  if (!r) return false;
  const aantalTekst = r.qty > 1 ? `alle ${r.qty} exemplaren van ` : "";
  if (!confirm(`${aantalTekst}"${r.name}" (${r.setName} #${r.num}${r.foil !== "normal" ? ", " + r.foil : ""}) echt verwijderen uit je collectie?`)) return false;
  rows = rows.filter((x) => x.key !== key);
  await bewaar(); bouwSetFilter(); verversAlles();
  toast(`${r.name} verwijderd uit je collectie`);
  return true;
}

/* ---------- Detail ---------- */
function openSheet(html) {
  $("#sheet").innerHTML = html;
  $("#sheet-achtergrond").hidden = false;
}
function sluitSheet() { $("#sheet-achtergrond").hidden = true; }
$("#sheet-achtergrond").addEventListener("click", (e) => {
  if (e.target.id === "sheet-achtergrond") sluitSheet();
});
function openDetail(key) {
  const r = rows.find((x) => x.key === key);
  if (!r) return;
  openSheet(`
    <img class="grote-art" src="${artUrl(r.id, "normal")}" alt="${esc(r.name)}">
    <h2>${esc(r.name)}</h2>
    <p class="meta">${esc(r.setName)} (${esc(r.set.toUpperCase())}) · #${esc(r.num)} · ${esc(r.rarity)}${r.foil !== "normal" ? " · " + esc(r.foil) : ""}</p>
    <p class="meta">${esc(r.type || "")}</p>
    <p class="prijs-groot">${eur(r.price)}</p>
    <p class="prijs-bron">Cardmarket-trendprijs via Scryfall${r.priceDate ? ", opgehaald " + esc(r.priceDate) : ""}</p>
    <div class="aantalrij">
      <button id="min" aria-label="Eén minder">−</button>
      <span class="aantal" id="aantal">${r.qty}</span>
      <button id="plus" aria-label="Eén meer">+</button>
    </div>
    <div class="sheet-knoppen">
      <a class="knop breed" style="text-align:center;text-decoration:none" target="_blank" rel="noopener"
         href="https://scryfall.com/card/${encodeURIComponent(r.set)}/${encodeURIComponent(r.num)}">Bekijk op Scryfall</a>
      <button class="knop gevaar" id="verwijder">🗑 Verwijder deze kaart uit collectie</button>
      <button class="knop" id="sluit">Sluiten</button>
    </div>`);
  const zetAantal = async (nieuw) => {
    if (nieuw < 1) { if (await verwijderKaart(key)) sluitSheet(); return; }
    r.qty = nieuw; $("#aantal").textContent = nieuw;
    await bewaar(); verversAlles();
  };
  $("#plus").onclick = () => zetAantal(r.qty + 1);
  $("#min").onclick = () => zetAantal(r.qty - 1);
  $("#sluit").onclick = sluitSheet;
  $("#verwijder").onclick = async () => {
    if (await verwijderKaart(key)) sluitSheet();
  };
}

/* ---------- Toevoegen via Scryfall ---------- */
async function zoekScryfall() {
  const q = $("#toevoeg-zoek").value.trim();
  if (!q) return;
  $("#toevoeg-status").textContent = "Zoeken bij Scryfall…";
  $("#toevoeg-grid").innerHTML = "";
  try {
    const url = "https://api.scryfall.com/cards/search?unique=prints&order=released&q=" +
      encodeURIComponent(`name:"${q}"`);
    const res = await fetch(url, {headers: {Accept: "application/json"}});
    if (res.status === 404) { $("#toevoeg-status").textContent = "Niets gevonden. Controleer de naam."; return; }
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    $("#toevoeg-status").textContent = `${data.data.length} printings gevonden. Tik op de printing die jij hebt.`;
    $("#toevoeg-grid").innerHTML = data.data.map((c) => {
      const prijs = c.prices?.eur ?? c.prices?.eur_foil;
      const heb = rows.some((r) => r.id === c.id);
      return `<button class="kaart" data-id="${c.id}">
        <img loading="lazy" src="${artUrl(c.id, "small")}" alt="${esc(c.name)}">
        <div class="info"><div class="naam">${esc(c.name)}${heb ? '<span class="badge">heb je al</span>' : ""}</div>
        <div class="meta">${esc(c.set_name)} · #${esc(c.collector_number)} · ${esc(c.rarity)}</div>
        <div class="prijs">${eur(prijs ? Number(prijs) : null)}</div></div></button>`;
    }).join("");
    document.querySelectorAll("#toevoeg-grid .kaart").forEach((el) =>
      el.addEventListener("click", () => {
        const kaart = data.data.find((c) => c.id === el.dataset.id);
        openToevoeg(kaart);
      }));
  } catch (e) {
    $("#toevoeg-status").textContent = "Zoeken mislukt. Heb je internet?";
  }
}
function openToevoeg(c) {
  let aantal = 1;
  const finishes = c.finishes || ["nonfoil"];
  openSheet(`
    <img class="grote-art" src="${artUrl(c.id, "normal")}" alt="${esc(c.name)}">
    <h2>${esc(c.name)}</h2>
    <p class="meta">${esc(c.set_name)} (${esc(c.set.toUpperCase())}) · #${esc(c.collector_number)} · ${esc(c.rarity)}</p>
    <p class="prijs-groot">${eur(c.prices?.eur ? Number(c.prices.eur) : null)}</p>
    <p class="prijs-bron">Cardmarket-trendprijs via Scryfall</p>
    <div class="aantalrij">
      <button id="min" aria-label="Eén minder">−</button>
      <span class="aantal" id="aantal">1</span>
      <button id="plus" aria-label="Eén meer">+</button>
    </div>
    <label class="toggle" style="justify-content:center">
      <input type="checkbox" id="foil" ${finishes.includes("foil") ? "" : "disabled"}> Foil
    </label>
    <div class="sheet-knoppen">
      <button class="knop primair" id="voeg-toe">Voeg toe aan collectie</button>
      <button class="knop" id="sluit">Annuleer</button>
    </div>`);
  $("#plus").onclick = () => { aantal++; $("#aantal").textContent = aantal; };
  $("#min").onclick = () => { if (aantal > 1) aantal--; $("#aantal").textContent = aantal; };
  $("#sluit").onclick = sluitSheet;
  $("#voeg-toe").onclick = async () => {
    const foil = $("#foil").checked ? "foil" : "normal";
    const bestaand = rows.find((r) => r.id === c.id && r.foil === foil &&
      r.condition === "near_mint" && r.lang === "en") ||
      rows.find((r) => r.id === c.id && r.foil === foil);
    const key = `${c.id}|${foil}|near_mint|en`;
    const prijsTekst = foil === "foil" ? c.prices?.eur_foil : c.prices?.eur;
    if (bestaand) {
      bestaand.qty += aantal;
    } else {
      rows.push({
        key, id: c.id, name: c.name, set: c.set, setName: c.set_name,
        num: c.collector_number, foil, rarity: c.rarity, qty: aantal,
        colors: c.colors || c.card_faces?.[0]?.colors || [],
        ci: c.color_identity || [], type: c.type_line || "",
        price: prijsTekst ? Number(prijsTekst) : null,
        priceDate: new Date().toISOString().slice(0, 10),
        condition: "near_mint", lang: "en", manaboxId: "", purchase: "",
        added: new Date().toISOString(),
      });
    }
    await bewaar(); bouwSetFilter(); sluitSheet(); verversAlles();
    toast(`${c.name} toegevoegd`);
  };
}

/* ---------- Dashboard ---------- */
function bouwDashboard() {
  const t = totalen();
  $("#dash-stats").innerHTML = [
    [t.kaarten.toLocaleString("nl-NL"), "kaarten"],
    [t.uniek.toLocaleString("nl-NL"), "unieke namen"],
    [t.sets.toLocaleString("nl-NL"), "sets"],
    [eur(t.waarde), "totale waarde"],
  ].map(([w, l]) => `<div class="stat"><div class="waarde">${w}</div><div class="label">${l}</div></div>`).join("") +
    (t.zonderPrijs ? `<p class="telling" style="grid-column:1/-1">${t.zonderPrijs} kaarten hebben geen EUR-prijs en tellen niet mee in de waarde.</p>` : "");
  const top = [...rows].sort((a, b) => (b.price || 0) * b.qty - (a.price || 0) * a.qty).slice(0, 10);
  $("#dash-top").innerHTML = top.map((r) =>
    `<button class="rij" data-key="${esc(r.key)}"><span>${esc(r.name)}<div class="sub">${esc(r.setName)}${r.qty > 1 ? " · " + r.qty + "×" : ""}</div></span>
     <span class="rechts">${eur((r.price || 0) * r.qty)}</span></button>`).join("");
  document.querySelectorAll("#dash-top .rij").forEach((el) =>
    el.addEventListener("click", () => openDetail(el.dataset.key)));
  const kleurNamen = {W: "Wit", U: "Blauw", B: "Zwart", R: "Rood", G: "Groen", C: "Kleurloos", M: "Meerkleurig"};
  const perKleur = {};
  for (const r of rows) {
    const k = !(r.colors || []).length ? "C" : r.colors.length > 1 ? "M" : r.colors[0];
    perKleur[k] = (perKleur[k] || 0) + (r.price || 0) * r.qty;
  }
  $("#dash-kleuren").innerHTML = Object.entries(perKleur)
    .sort((a, b) => b[1] - a[1])
    .map(([k, w]) => `<div class="rij"><span>${kleurNamen[k]}</span><span class="rechts">${eur(w)}</span></div>`).join("");
  const perSet = {};
  for (const r of rows) perSet[r.setName] = (perSet[r.setName] || 0) + (r.price || 0) * r.qty;
  $("#dash-sets").innerHTML = Object.entries(perSet)
    .sort((a, b) => b[1] - a[1]).slice(0, 10)
    .map(([naam, w]) => `<div class="rij"><span>${esc(naam)}</span><span class="rechts">${eur(w)}</span></div>`).join("");
}
async function verversPrijzen() {
  const knop = $("#prijzen-verversen");
  knop.disabled = true;
  const ids = [...new Set(rows.map((r) => r.id))];
  let gedaan = 0, bijgewerkt = 0;
  try {
    for (let i = 0; i < ids.length; i += 75) {
      const batch = ids.slice(i, i + 75);
      $("#prijs-status").textContent = `Prijzen ophalen… ${gedaan} van ${ids.length}`;
      const res = await fetch("https://api.scryfall.com/cards/collection", {
        method: "POST", headers: {"Content-Type": "application/json", Accept: "application/json"},
        body: JSON.stringify({identifiers: batch.map((id) => ({id}))}),
      });
      if (!res.ok) throw new Error(res.status);
      const data = await res.json();
      const vandaag = new Date().toISOString().slice(0, 10);
      for (const c of data.data) {
        for (const r of rows.filter((x) => x.id === c.id)) {
          const p = r.foil === "foil" ? c.prices?.eur_foil
            : r.foil === "etched" ? c.prices?.eur_etched : c.prices?.eur;
          r.price = p ? Number(p) : null;
          r.priceDate = vandaag;
          bijgewerkt++;
        }
      }
      gedaan += batch.length;
      await new Promise((r) => setTimeout(r, 120));
    }
    await bewaar(); verversAlles();
    $("#prijs-status").textContent =
      `Klaar: prijzen bijgewerkt op ${new Date().toLocaleDateString("nl-NL")} (Cardmarket-trend via Scryfall).`;
    toast("Prijzen bijgewerkt");
  } catch (e) {
    $("#prijs-status").textContent = "Prijzen verversen mislukt. Heb je internet?";
  } finally { knop.disabled = false; }
}

/* ---------- CSV export / import (ManaBox-formaat) ---------- */
const CSV_KOP = ["Name", "Set code", "Set name", "Collector number", "Foil", "Rarity",
  "Quantity", "ManaBox ID", "Scryfall ID", "Purchase price", "Misprint", "Altered",
  "Signed", "Condition", "Language", "Proxy", "Purchase price currency", "Added"];
const csvVeld = (v) => /[",\n]/.test(String(v ?? "")) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v ?? "");
function exporteerCsv() {
  const regels = [CSV_KOP.join(",")];
  for (const r of rows) {
    regels.push([r.name, r.set.toUpperCase(), r.setName, r.num, r.foil, r.rarity, r.qty,
      r.manaboxId || "", r.id, r.purchase || "", "false", "false", "false",
      r.condition || "near_mint", r.lang || "en", "false", "EUR", r.added || ""]
      .map(csvVeld).join(","));
  }
  const blob = new Blob([regels.join("\n")], {type: "text/csv"});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `magic-collectie-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast("CSV geëxporteerd");
}
function parseCsv(tekst) {
  const regels = [];
  let rij = [], veld = "", inQuotes = false;
  for (let i = 0; i < tekst.length; i++) {
    const c = tekst[i];
    if (inQuotes) {
      if (c === '"' && tekst[i + 1] === '"') { veld += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else veld += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { rij.push(veld); veld = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && tekst[i + 1] === "\n") i++;
      rij.push(veld); veld = "";
      if (rij.length > 1 || rij[0]) regels.push(rij);
      rij = [];
    } else veld += c;
  }
  if (veld || rij.length) { rij.push(veld); regels.push(rij); }
  const kop = regels[0].map((h) => h.trim());
  return regels.slice(1).map((r) => Object.fromEntries(kop.map((h, i) => [h, r[i] ?? ""])));
}
async function importeerCsv(bestand) {
  const tekst = await bestand.text();
  const records = parseCsv(tekst).filter((r) => r["Scryfall ID"]);
  if (!records.length) { toast("Geen kaarten gevonden in dit CSV-bestand"); return; }
  const vervangen = confirm(
    `${records.length} rijen gevonden.\n\nOK = huidige collectie vervangen door dit bestand.\nAnnuleer = samenvoegen met huidige collectie.`);
  const gezien = {};
  const nieuw = records.map((r) => {
    const bestaand = rows.find((x) => x.id === r["Scryfall ID"] && x.foil === r["Foil"]);
    const basis = `${r["Scryfall ID"]}|${r["Foil"]}|${r["Condition"] || "near_mint"}|${r["Language"] || "en"}`;
    const n = gezien[basis] || 0; gezien[basis] = n + 1;
    return {
      key: n === 0 ? basis : `${basis}|${n}`, id: r["Scryfall ID"], name: r["Name"],
      set: (r["Set code"] || "").toLowerCase(), setName: r["Set name"],
      num: r["Collector number"], foil: r["Foil"] || "normal", rarity: r["Rarity"],
      qty: parseInt(r["Quantity"], 10) || 1,
      colors: bestaand?.colors || [], ci: bestaand?.ci || [], type: bestaand?.type || "",
      price: bestaand?.price ?? null, priceDate: bestaand?.priceDate || "",
      condition: r["Condition"] || "near_mint", lang: r["Language"] || "en",
      manaboxId: r["ManaBox ID"] || "", purchase: r["Purchase price"] || "",
      added: r["Added"] || "",
    };
  });
  if (vervangen) {
    rows = nieuw;
  } else {
    for (const n of nieuw) {
      const b = rows.find((x) => x.id === n.id && x.foil === n.foil &&
        x.condition === n.condition && x.lang === n.lang);
      if (b) b.qty = Math.max(b.qty, n.qty); else rows.push(n);
    }
  }
  await bewaar(); bouwSetFilter(); verversAlles();
  toast("Import klaar. Tip: ververs daarna de prijzen.");
}


/* ---------- Excel-export (.xlsx, zonder externe library) ---------- */
const XLSX_KOP = ["Naam", "Set", "Setcode", "Nummer", "Zeldzaamheid", "Foil",
  "Aantal", "Prijs per kaart (€)", "Totale waarde (€)", "Conditie", "Taal", "Scryfall ID"];
function xlsxRijen() {
  return [...rows]
    .sort((a, b) => a.name.localeCompare(b.name) || a.setName.localeCompare(b.setName))
    .map((r) => [r.name, r.setName, (r.set || "").toUpperCase(), String(r.num ?? ""),
      r.rarity, r.foil, r.qty, r.price, r.price == null ? null : r.price * r.qty,
      r.condition || "near_mint", r.lang || "en", r.id]);
}
const xmlEsc = (v) => String(v ?? "").replace(/[<>&"']/g, (c) =>
  ({"<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;"}[c]));
function kolomLetter(n) { let s = ""; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
function xlsxSheetXml() {
  const data = xlsxRijen();
  const laatste = data.length + 1, totaalRij = laatste + 1;
  const cel = (r, c, v, stijl) => {
    const ref = kolomLetter(c) + r;
    if (v == null || v === "") return `<c r="${ref}"${stijl ? ` s="${stijl}"` : ""}/>`;
    if (typeof v === "number") return `<c r="${ref}"${stijl ? ` s="${stijl}"` : ""}><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${stijl ? ` s="${stijl}"` : ""}><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
  };
  let xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${[38,30,10,10,14,10,9,17,17,12,8,38].map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join("")}</cols>
<sheetData>`;
  xml += `<row r="1" ht="24" customHeight="1">` + XLSX_KOP.map((h, c) => cel(1, c, h, 1)).join("") + "</row>";
  data.forEach((rij, i) => {
    const r = i + 2;
    xml += `<row r="${r}">` + rij.map((v, c) => cel(r, c, v, c === 7 || c === 8 ? 2 : 0)).join("") + "</row>";
  });
  xml += `<row r="${totaalRij}" ht="24" customHeight="1">` +
    cel(totaalRij, 0, "TOTAAL", 3) +
    [1,2,3,4,5].map((c) => cel(totaalRij, c, null, 3)).join("") +
    `<c r="G${totaalRij}" s="3"><f>SUM(G2:G${laatste})</f><v>${data.reduce((s,r)=>s+r[6],0)}</v></c>` +
    cel(totaalRij, 7, null, 3) +
    `<c r="I${totaalRij}" s="4"><f>SUM(I2:I${laatste})</f><v>${data.reduce((s,r)=>s+(r[8]||0),0).toFixed(2)}</v></c>` +
    [9,10,11].map((c) => cel(totaalRij, c, null, 3)).join("") + "</row>";
  xml += `</sheetData><autoFilter ref="A1:L${laatste}"/></worksheet>`;
  return xml;
}
const CRC_TABEL = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes) { let c = 0xFFFFFFFF; for (const b of bytes) c = CRC_TABEL[(c ^ b) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
async function zipStore(bestanden) {
  const enc = new TextEncoder(); const delen = []; const centraal = []; let offset = 0;
  const u16 = (v) => new Uint8Array([v & 255, (v >> 8) & 255]);
  const u32 = (v) => new Uint8Array([v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255]);
  for (const [naam, tekst] of bestanden) {
    const naamBytes = enc.encode(naam), ruw = enc.encode(tekst), crc = crc32(ruw);
    let data = ruw, methode = 0;
    if (typeof CompressionStream !== "undefined") {
      try {
        const stroom = new Blob([ruw]).stream()
          .pipeThrough(new CompressionStream("deflate-raw"));
        data = new Uint8Array(await new Response(stroom).arrayBuffer());
        methode = 8;
      } catch (e) { data = ruw; methode = 0; }
    }
    const lokaal = [u32(0x04034b50), u16(20), u16(0x800), u16(methode), u16(0), u16(0x21),
      u32(crc), u32(data.length), u32(ruw.length), u16(naamBytes.length), u16(0), naamBytes, data];
    delen.push(...lokaal);
    centraal.push(u32(0x02014b50), u16(20), u16(20), u16(0x800), u16(methode), u16(0), u16(0x21),
      u32(crc), u32(data.length), u32(ruw.length), u16(naamBytes.length), u16(0), u16(0),
      u16(0), u16(0), u32(0), u32(offset), naamBytes);
    offset += lokaal.reduce((s, d) => s + d.length, 0);
  }
  const centraalBytes = centraal.reduce((s, d) => s + d.length, 0);
  delen.push(...centraal, u32(0x06054b50), u16(0), u16(0), u16(bestanden.length),
    u16(bestanden.length), u32(centraalBytes), u32(offset), u16(0));
  return new Blob(delen, {type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}
async function maakXlsxBlob() {
  return zipStore([
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Collectie" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="€#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFF5E9C8"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2B2148"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/></cellXfs></styleSheet>`],
    ["xl/worksheets/sheet1.xml", xlsxSheetXml()],
  ]);
}
function csvTekst() {
  const regels = [CSV_KOP.join(",")];
  for (const r of rows) regels.push([r.name, r.set.toUpperCase(), r.setName, r.num, r.foil,
    r.rarity, r.qty, r.manaboxId || "", r.id, r.purchase || "", "false", "false", "false",
    r.condition || "near_mint", r.lang || "en", "false", "EUR", r.added || ""].map(csvVeld).join(","));
  return regels.join("\n");
}
function downloadBlob(blob, naam) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = naam; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const vandaag = () => new Date().toISOString().slice(0, 10);
async function exporteerExcel() {
  downloadBlob(await maakXlsxBlob(), `magic-collectie-${vandaag()}.xlsx`);
  toast("Excel-bestand geëxporteerd");
}
async function deelBestand(blob, naam) {
  // In de Mac-app: echt macOS-deelmenu via de native brug.
  if (window.webkit?.messageHandlers?.magicNative) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binair = "";
    for (let i = 0; i < bytes.length; i += 32768)
      binair += String.fromCharCode(...bytes.subarray(i, i + 32768));
    window.webkit.messageHandlers.magicNative.postMessage(
      {actie: "deel-bestand", naam, base64: btoa(binair)});
    return;
  }
  const bestand = new File([blob], naam, {type: blob.type});
  if (navigator.canShare?.({files: [bestand]})) {
    try { await navigator.share({files: [bestand], title: "Magic Collectie"}); return; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  downloadBlob(blob, naam);
  toast("Delen kan hier niet; bestand is gedownload");
}

/* ---------- iCloud-back-up (alleen in de Mac-app) ---------- */
function icloudBeschikbaar() { return !!window.webkit?.messageHandlers?.magicNative; }
function icloudStatus() {
  const el = $("#icloud-status"); if (!el) return;
  el.textContent = icloudBeschikbaar()
    ? "Beschikbaar in deze Mac-app. De back-up komt in iCloud Drive → Magic Collectie."
    : "Alleen beschikbaar in de Mac-app op je MacBook of Mac mini.";
  $("#icloud-backup-knop").disabled = !icloudBeschikbaar();
  $("#icloud-herstel-knop").disabled = !icloudBeschikbaar();
}
function icloudBackup() {
  if (!icloudBeschikbaar()) return;
  window.webkit.messageHandlers.magicNative.postMessage({actie: "icloud-backup",
    inhoud: JSON.stringify({app: "Magic Collectie", versie: APP_VERSIE,
      gemaaktOp: new Date().toISOString(), updatedAt, rows}),
    csv: csvTekst()});
}
function icloudHerstelVraag() {
  if (!icloudBeschikbaar()) return;
  window.webkit.messageHandlers.magicNative.postMessage({actie: "icloud-herstel"});
}
// Wordt door de Mac-app aangeroepen na bevestiging in een macOS-venster.
window.magicIcloudHerstel = async (jsonTekst) => {
  try {
    const data = JSON.parse(jsonTekst);
    if (!Array.isArray(data.rows) || !data.rows.length) throw new Error("leeg");
    rows = data.rows; updatedAt = data.updatedAt || Date.now();
    await dbSchrijf(); bouwSetFilter(); verversAlles();
    toast("Collectie teruggezet uit iCloud-back-up");
  } catch (e) { toast("Back-up kon niet worden gelezen"); }
};
window.magicNativeMelding = (tekst) => toast(tekst);

/* ---------- UI ---------- */
let toastTimer = null;
function toast(tekst) {
  const el = $("#toast");
  el.textContent = tekst; el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}
document.querySelectorAll(".tabbar button").forEach((knop) => {
  knop.addEventListener("click", () => {
    document.querySelectorAll(".tabbar button").forEach((b) => b.classList.toggle("actief", b === knop));
    document.querySelectorAll(".tab").forEach((t) =>
      t.classList.toggle("active", t.id === "tab-" + knop.dataset.tab));
    window.scrollTo(0, 0);
  });
});
["zoek", "filter-set", "filter-rarity", "filter-foil", "sorteer"].forEach((id) =>
  $("#" + id).addEventListener("input", pasFiltersToe));
document.querySelectorAll("#kleur-chips .chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    actiefKleur = actiefKleur === chip.dataset.kleur ? "" : chip.dataset.kleur;
    document.querySelectorAll("#kleur-chips .chip").forEach((c) =>
      c.classList.toggle("actief", c.dataset.kleur === actiefKleur));
    pasFiltersToe();
  });
});
$("#meer-laden").addEventListener("click", () => { toonAantal += 60; tekenGrid(); });
$("#toevoeg-knop").addEventListener("click", zoekScryfall);
$("#toevoeg-zoek").addEventListener("keydown", (e) => { if (e.key === "Enter") zoekScryfall(); });
$("#prijzen-verversen").addEventListener("click", verversPrijzen);
$("#export-knop").addEventListener("click", exporteerCsv);
$("#export-excel-knop").addEventListener("click", exporteerExcel);
$("#dash-export-excel").addEventListener("click", exporteerExcel);
$("#dash-export-csv").addEventListener("click", exporteerCsv);
$("#deel-excel-knop").addEventListener("click", async () =>
  deelBestand(await maakXlsxBlob(), `magic-collectie-${vandaag()}.xlsx`));
$("#deel-csv-knop").addEventListener("click", () =>
  deelBestand(new Blob([csvTekst()], {type: "text/csv"}), `magic-collectie-${vandaag()}.csv`));
$("#header-export").addEventListener("click", () =>
  document.querySelector('[data-tab="meer"]').click());
$("#icloud-backup-knop").addEventListener("click", icloudBackup);
$("#icloud-herstel-knop").addEventListener("click", icloudHerstelVraag);
$("#import-bestand").addEventListener("change", (e) => {
  if (e.target.files[0]) importeerCsv(e.target.files[0]);
  e.target.value = "";
});
let installeerEvent = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault(); installeerEvent = e;
  $("#installeer-knop").hidden = false;
});
$("#installeer-knop").addEventListener("click", async () => {
  if (!installeerEvent) return;
  installeerEvent.prompt();
  await installeerEvent.userChoice;
  installeerEvent = null; $("#installeer-knop").hidden = true;
});
/* ---------- Commander / EDHREC ----------
   EDHREC heeft geen officiële publieke API: de app linkt naar EDHREC-pagina's
   en scrape't niets. Decklijsten plak/importeer je zelf; kaartinfo,
   art en prijzen komen van Scryfall en de eigen collectie. */
const BASIS_LANDEN = ["Plains","Island","Swamp","Mountain","Forest","Wastes",
  "Snow-Covered Plains","Snow-Covered Island","Snow-Covered Swamp",
  "Snow-Covered Mountain","Snow-Covered Forest"];
const ONBEPERKT = [...BASIS_LANDEN, "Relentless Rats","Rat Colony","Shadowborn Apostle",
  "Persistent Petitioners","Dragon's Approach","Slime Against Humanity","Seven Dwarves"];
const KLEUR_NAMEN = {W:"Wit",U:"Blauw",B:"Zwart",R:"Rood",G:"Groen"};
const normNaam = (n) => String(n||"").toLowerCase().normalize("NFD")
  .replace(/[\u0300-\u036f]/g,"").replace(/\s+/g," ").trim();
const voorNaam = (n) => String(n||"").split("//")[0].trim();
function edhrecSlug(naam) {
  return normNaam(voorNaam(naam)).replace(/['’]/g,"").replace(/[^a-z0-9]+/g,"-")
    .replace(/^-+|-+$/g,"");
}
const edhrecCommanderUrl = (naam) => "https://edhrec.com/commanders/" + edhrecSlug(naam);
const edhrecKaartUrl = (naam) => "https://edhrec.com/cards/" + edhrecSlug(naam);

function parseDecklist(tekst) {
  const kaarten = []; let commander = ""; let sectie = "deck";
  const voegToe = (naam, aantal) => {
    naam = naam.trim(); if (!naam || !(aantal > 0)) return;
    const bestaand = kaarten.find((k) => normNaam(k.name) === normNaam(naam));
    if (bestaand) bestaand.qty += aantal; else kaarten.push({name: naam, qty: aantal});
  };
  for (let regel of String(tekst||"").split(/\r?\n/)) {
    regel = regel.trim();
    if (!regel) continue;
    const kop = regel.toLowerCase().replace(/:$/,"");
    if (["commander","commanders"].includes(kop)) { sectie = "commander"; continue; }
    if (["deck","mainboard","main","cards"].includes(kop)) { sectie = "deck"; continue; }
    if (["sideboard","maybeboard","considering","tokens"].includes(kop)) { sectie = "overslaan"; continue; }
    if (sectie === "overslaan") continue;
    if (/^\/\//.test(regel) && !regel.includes(" // ")) continue;
    let m = regel.match(/^(\d+)\s*x?\s+(.+)$/i);
    let aantal = 1, rest = regel;
    if (m) { aantal = parseInt(m[1],10); rest = m[2].trim(); }
    // Archidekt/Moxfield/ManaBox-achtervoegsels weghalen: (SET) 123 *F* [Categorie] #tag
    rest = rest.replace(/\s*\[[^\]]*\]\s*$/,"").replace(/\s*\*[^*]*\*\s*$/,"")
      .replace(/\s+\([A-Za-z0-9]{2,6}\)\s+[A-Za-z0-9★-]+\s*$/,"")
      .replace(/\s+\([A-Za-z0-9]{2,6}\)\s*$/,"").replace(/\s+#[^\s]+$/,"").trim();
    if (!rest || /^(total|totaal)\b/i.test(rest)) continue;
    if (/^(commander op edhrec|edhrec|moxfield|archidekt)\s*:/i.test(rest)) continue;
    if (/^https?:\/\//i.test(rest)) continue;
    if (sectie === "commander" && !commander) commander = rest;
    voegToe(rest, aantal);
  }
  return {commander, cards: kaarten,
    totaal: kaarten.reduce((s,k)=>s+k.qty,0)};
}
function collectieIndex() {
  const idx = new Map();
  for (const r of rows) {
    for (const sleutel of new Set([normNaam(r.name), normNaam(voorNaam(r.name))])) {
      if (!idx.has(sleutel)) idx.set(sleutel, []);
      idx.get(sleutel).push(r);
    }
  }
  return idx;
}
function matchDeck(deckCards, scryfallInfo = {}) {
  const idx = collectieIndex();
  const regels = deckCards.map((k) => {
    const printings = idx.get(normNaam(k.name)) || idx.get(normNaam(voorNaam(k.name))) || [];
    const uniek = [...new Map(printings.map((r)=>[r.key,r])).values()];
    const inBezit = uniek.reduce((s,r)=>s+r.qty,0);
    const info = scryfallInfo[normNaam(k.name)] || scryfallInfo[normNaam(voorNaam(k.name))] || null;
    const goedkoopste = uniek.filter((r)=>r.price!=null).sort((a,b)=>a.price-b.price)[0] || uniek[0] || null;
    const prijs = goedkoopste?.price ?? info?.price ?? null;
    return {name: k.name, nodig: k.qty, inBezit,
      ontbreekt: Math.max(0, k.qty - inBezit), printings: uniek,
      artId: goedkoopste?.id || info?.id || null, prijs,
      cmc: info?.cmc ?? null, ci: info?.ci || goedkoopste?.ci || [],
      type: info?.type || goedkoopste?.type || ""};
  });
  const totaal = regels.reduce((s,r)=>s+r.nodig,0);
  const heb = regels.reduce((s,r)=>s+Math.min(r.nodig,r.inBezit),0);
  const ontbrekend = regels.filter((r)=>r.ontbreekt>0);
  return {regels, totaal, heb, ontbrekend,
    ontbrekendAantal: ontbrekend.reduce((s,r)=>s+r.ontbreekt,0),
    ontbrekendPrijs: ontbrekend.reduce((s,r)=>s+(r.prijs||0)*r.ontbreekt,0),
    ontbrekendZonderPrijs: ontbrekend.filter((r)=>r.prijs==null).length};
}
function deckStatistieken(match) {
  const curve = [0,0,0,0,0,0,0,0]; let mvSom=0, mvAantal=0;
  const kleuren = {W:0,U:0,B:0,R:0,G:0,C:0};
  for (const r of match.regels) {
    const isLand = /\bLand\b/.test(r.type||"");
    if (!isLand && r.cmc != null) {
      curve[Math.min(7, Math.floor(r.cmc))] += r.nodig;
      mvSom += r.cmc * r.nodig; mvAantal += r.nodig;
    }
    if (!(r.ci||[]).length) kleuren.C += r.nodig;
    else for (const c of r.ci) if (kleuren[c]!=null) kleuren[c] += r.nodig;
  }
  return {curve, gemiddeldeMv: mvAantal ? mvSom/mvAantal : null, kleuren};
}
let scryfallCache = {};
try { scryfallCache = JSON.parse(localStorage.getItem("magic-scryfall-cache")||"{}"); } catch(e) {}
async function haalScryfallInfo(namen) {
  const nodig = [...new Set(namen.map(voorNaam))]
    .filter((n)=>!scryfallCache[normNaam(n)]);
  for (let i=0;i<nodig.length;i+=75) {
    const batch = nodig.slice(i,i+75);
    try {
      const res = await fetch("https://api.scryfall.com/cards/collection", {
        method:"POST", headers:{"Content-Type":"application/json",Accept:"application/json"},
        body: JSON.stringify({identifiers: batch.map((name)=>({name}))})});
      if (!res.ok) break;
      const data = await res.json();
      for (const c of data.data) {
        const info = {id:c.id, name:c.name, cmc:c.cmc ?? c.card_faces?.[0]?.cmc ?? null,
          ci:c.color_identity||[], colors:c.colors||c.card_faces?.[0]?.colors||[],
          type:c.type_line||"", set:c.set, setName:c.set_name, num:c.collector_number,
          rarity:c.rarity, price:c.prices?.eur?Number(c.prices.eur):null,
          legalCommander:c.legalities?.commander||""};
        scryfallCache[normNaam(c.name)] = info;
        scryfallCache[normNaam(voorNaam(c.name))] = info;
      }
    } catch(e) { break; }
    await new Promise((r)=>setTimeout(r,120));
  }
  try { localStorage.setItem("magic-scryfall-cache", JSON.stringify(scryfallCache)); } catch(e) {}
  return scryfallCache;
}

/* Huidig deck in de bouwer + bewaarde decks (lokaal) */
let huidigDeck = {id:null, name:"", commander:"", cards:[]};
let laatsteMatch = null;
function bewaardeDecks() {
  try { return JSON.parse(localStorage.getItem("magic-decks")||"[]"); } catch(e){ return []; }
}
function bewaarDecksLijst(lijst) {
  try { localStorage.setItem("magic-decks", JSON.stringify(lijst)); } catch(e){}
}
function deckTotaal(deck=huidigDeck) { return deck.cards.reduce((s,k)=>s+k.qty,0); }
function deckWaarschuwingen(deck=huidigDeck) {
  const w = []; const totaal = deckTotaal(deck);
  if (!deck.commander) w.push("Nog geen commander gekozen.");
  if (totaal !== 100) w.push(`Deck heeft ${totaal} kaarten; Commander is precies 100 inclusief commander (${totaal<100?`nog ${100-totaal} erbij`:`${totaal-100} te veel`}).`);
  for (const k of deck.cards)
    if (k.qty > 1 && !ONBEPERKT.some((n)=>normNaam(n)===normNaam(k.name)))
      w.push(`Singleton: ${k.name} staat ${k.qty}× in het deck.`);
  const cmdInfo = scryfallCache[normNaam(deck.commander)] ||
    rows.find((r)=>normNaam(r.name)===normNaam(deck.commander));
  const cmdCi = cmdInfo?.ci || null;
  if (deck.commander && cmdCi) {
    for (const k of deck.cards) {
      const info = scryfallCache[normNaam(k.name)] ||
        rows.find((r)=>normNaam(r.name)===normNaam(k.name)||normNaam(voorNaam(r.name))===normNaam(voorNaam(k.name)));
      const ci = info?.ci || [];
      const buiten = ci.filter((c)=>!cmdCi.includes(c));
      if (buiten.length) w.push(`Kleuridentiteit: ${k.name} (${ci.join("")}) past niet bij ${deck.commander} (${cmdCi.join("")||"kleurloos"}).`);
      if (info?.legalCommander === "banned") w.push(`Verbannen in Commander: ${k.name}.`);
    }
  } else if (deck.commander) {
    w.push("Kleuridentiteit nog niet gecontroleerd: zet de commander opnieuw met internet aan, dan haalt de app de gegevens bij Scryfall.");
  }
  return w;
}
function pipsHtml(ci) {
  if (!(ci||[]).length) return '<span class="pip c">C</span>';
  return ci.map((c)=>`<span class="pip ${c.toLowerCase()}">${c}</span>`).join("");
}
function curveHtml(stats) {
  const max = Math.max(1,...stats.curve);
  return `<div class="cmd-curve">${stats.curve.map((n,i)=>`
    <div class="cmd-curve-kolom"><div class="cmd-curve-balk" style="height:${Math.round(n/max*100)}%"></div>
    <div class="cmd-curve-n">${n}</div><div class="cmd-curve-label">${i===7?"7+":i}</div></div>`).join("")}</div>`;
}
function matchHtml(match, stats) {
  const pct = match.totaal ? Math.round(match.heb/match.totaal*100) : 0;
  const kleurRij = Object.entries(stats.kleuren).filter(([,n])=>n>0)
    .map(([c,n])=>`<span class="cmd-kleur">${pipsHtml(c==="C"?[]:[c])} ${n}</span>`).join("");
  const regelHtml = (r) => `
    <div class="cmd-kaartrij ${r.ontbreekt?"ontbreekt":"heb"}">
      ${r.artId?`<img loading="lazy" src="${artUrl(r.artId,"small")}" alt="">`:'<div class="cmd-geen-art">?</div>'}
      <div class="cmd-kaartinfo">
        <div class="naam">${esc(r.name)} <span class="meta">×${r.nodig}</span></div>
        <div class="meta">${esc(r.type||"")}${r.cmc!=null?` · mana value ${r.cmc}`:""}</div>
        <div class="meta">${r.inBezit?`In collectie: ${r.inBezit}× (${r.printings.map((p)=>esc(p.setName)+" #"+esc(p.num)+(p.foil!=="normal"?" "+esc(p.foil):"")).join(", ")})`:"Niet in je collectie"}</div>
      </div>
      <div class="cmd-kaartrechts">
        <span class="cmd-status ${r.ontbreekt?"nee":"ja"}">${r.ontbreekt?`Ontbreekt ${r.ontbreekt}`:"Heb je ✓"}</span>
        <span class="prijs">${eur(r.prijs)}</span>
        <a href="${edhrecKaartUrl(r.name)}" target="_blank" rel="noopener">EDHREC ↗</a>
      </div>
    </div>`;
  return `
  <div class="cmd-samenvatting">
    <div class="cmd-ring" style="--pct:${pct}"><span>${match.heb}/${match.totaal}</span></div>
    <div>
      <div class="cmd-samenvatting-titel">${match.heb} van ${match.totaal} kaarten in bezit (${pct}%)</div>
      <p class="uitleg">${match.ontbrekendAantal
        ? `Ontbrekend: ${match.ontbrekendAantal} kaarten, samen ongeveer <strong>${eur(match.ontbrekendPrijs)}</strong> (Cardmarket-trend via Scryfall${match.ontbrekendZonderPrijs?`, ${match.ontbrekendZonderPrijs} zonder prijs niet meegeteld`:""}). Alleen als info, geen koopadvies.`
        : "Je hebt dit hele deck al in je collectie. 🎉"}</p>
      <p class="uitleg">Gemiddelde mana value (zonder landen): <strong>${stats.gemiddeldeMv!=null?stats.gemiddeldeMv.toFixed(2).replace(".",","):"onbekend"}</strong></p>
      <div class="cmd-kleuren">${kleurRij}</div>
    </div>
  </div>
  <h4>Mana curve</h4>${curveHtml(stats)}
  ${match.ontbrekend.length?`<h4>Ontbrekende kaarten (${match.ontbrekendAantal})</h4>
    <div class="cmd-lijst">${match.ontbrekend.map(regelHtml).join("")}</div>`:""}
  <h4>Alle kaarten</h4>
  <div class="cmd-lijst">${match.regels.map(regelHtml).join("")}</div>`;
}
async function matchIngeplaktDeck() {
  const parsed = parseDecklist($("#deck-import").value);
  if (!parsed.cards.length) { toast("Plak eerst een decklijst"); return; }
  $("#deck-match-status").textContent = "Matchen met je collectie en kaartinfo ophalen bij Scryfall…";
  await haalScryfallInfo(parsed.cards.map((k)=>k.name));
  laatsteMatch = matchDeck(parsed.cards, scryfallCache);
  const stats = deckStatistieken(laatsteMatch);
  $("#deck-match-resultaat").innerHTML = matchHtml(laatsteMatch, stats);
  $("#deck-match-status").textContent =
    `${parsed.totaal} kaarten in de lijst${parsed.commander?`, commander: ${parsed.commander}`:""}.`;
  return parsed;
}
function tekenBouwer() {
  $("#deck-naam").value = huidigDeck.name || "";
  $("#deck-commander").value = huidigDeck.commander || "";
  const totaal = deckTotaal();
  const match = matchDeck(huidigDeck.cards, scryfallCache);
  const stats = deckStatistieken(match);
  const waarschuwingen = deckWaarschuwingen();
  $("#deck-bouwer-status").innerHTML = `
    <div class="cmd-bouwer-stats">
      <span class="cmd-teller ${totaal===100?"goed":""}">${totaal} / 100 kaarten</span>
      <span>${match.heb} in collectie</span>
      <span>${match.ontbrekendAantal} ontbrekend (${eur(match.ontbrekendPrijs)})</span>
      <span>Gem. mana value ${stats.gemiddeldeMv!=null?stats.gemiddeldeMv.toFixed(2).replace(".",","):"—"}</span>
      ${huidigDeck.commander?`<a href="${edhrecCommanderUrl(huidigDeck.commander)}" target="_blank" rel="noopener">Commander op EDHREC ↗</a>`:""}
    </div>
    ${curveHtml(stats)}
    ${waarschuwingen.length?`<div class="cmd-waarschuwingen">${waarschuwingen.map((w)=>`<p>⚠ ${esc(w)}</p>`).join("")}</div>`
      :'<p class="cmd-ok">✓ Deck klopt: 100 kaarten, singleton en kleuridentiteit in orde.</p>'}`;
  const gesorteerd = [...huidigDeck.cards].sort((a,b)=>
    (scryfallCache[normNaam(a.name)]?.cmc ?? 99) - (scryfallCache[normNaam(b.name)]?.cmc ?? 99) ||
    a.name.localeCompare(b.name));
  $("#deck-lijst").innerHTML = gesorteerd.length ? gesorteerd.map((k)=>{
    const r = match.regels.find((x)=>normNaam(x.name)===normNaam(k.name));
    return `<div class="cmd-deckrij">
      ${r?.artId?`<img loading="lazy" src="${artUrl(r.artId,"small")}" alt="">`:'<div class="cmd-geen-art">?</div>'}
      <div class="cmd-kaartinfo"><div class="naam">${esc(k.name)}${k.name===huidigDeck.commander?' <span class="badge">commander</span>':""}</div>
      <div class="meta">${esc(r?.type||"")} · ${r?.inBezit?`heb je ${r.inBezit}×`:"niet in collectie"} · ${eur(r?.prijs)}</div></div>
      ${pipsHtml(r?.ci)}
      <div class="cmd-aantal">
        <button data-deck-min="${esc(k.name)}" aria-label="Eén minder">−</button><span>${k.qty}</span>
        <button data-deck-plus="${esc(k.name)}" aria-label="Eén meer">+</button>
        <button data-deck-weg="${esc(k.name)}" aria-label="Verwijder">✕</button>
      </div></div>`;
  }).join("") : '<p class="leeg">Nog geen kaarten. Kies een commander en zoek kaarten hierboven, of plak een decklijst en zet hem in de bouwer.</p>';
  document.querySelectorAll("[data-deck-min]").forEach((b)=>b.onclick=()=>wijzigDeckKaart(b.dataset.deckMin,-1));
  document.querySelectorAll("[data-deck-plus]").forEach((b)=>b.onclick=()=>wijzigDeckKaart(b.dataset.deckPlus,1));
  document.querySelectorAll("[data-deck-weg]").forEach((b)=>b.onclick=()=>{
    huidigDeck.cards = huidigDeck.cards.filter((k)=>k.name!==b.dataset.deckWeg); tekenBouwer(); });
  tekenBewaardeDecks();
}
function wijzigDeckKaart(naam, delta) {
  const k = huidigDeck.cards.find((x)=>x.name===naam); if (!k) return;
  if (delta>0 && k.qty>=1 && !ONBEPERKT.some((n)=>normNaam(n)===normNaam(naam))) {
    toast("Singleton: deze kaart mag maar 1× in een Commander-deck"); return;
  }
  k.qty += delta;
  if (k.qty<1) huidigDeck.cards = huidigDeck.cards.filter((x)=>x!==k);
  tekenBouwer();
}
async function voegKaartAanDeckToe(naam) {
  await haalScryfallInfo([naam]);
  const info = scryfallCache[normNaam(naam)];
  const echteNaam = info?.name || naam;
  const bestaand = huidigDeck.cards.find((k)=>normNaam(k.name)===normNaam(echteNaam));
  if (bestaand && !ONBEPERKT.some((n)=>normNaam(n)===normNaam(echteNaam))) {
    toast("Singleton: deze kaart zit al in het deck"); return;
  }
  if (bestaand) bestaand.qty++; else huidigDeck.cards.push({name:echteNaam, qty:1});
  tekenBouwer(); toast(`${echteNaam} toegevoegd aan deck`);
}
function tekenBewaardeDecks() {
  const lijst = bewaardeDecks();
  $("#deck-bewaard-lijst").innerHTML = lijst.length ? lijst.map((d)=>`
    <div class="rij"><span>${esc(d.name||"Naamloos deck")}<div class="sub">${esc(d.commander||"geen commander")} · ${d.cards.reduce((s,k)=>s+k.qty,0)} kaarten</div></span>
    <span class="cmd-deck-acties">
      <button class="knop klein" data-deck-open="${d.id}">Open</button>
      <button class="knop klein" data-deck-verwijder="${d.id}">Verwijder</button>
    </span></div>`).join("")
    : '<div class="rij"><span>Nog geen bewaarde decks. Bouw er een en tik op Bewaar deck.</span></div>';
  document.querySelectorAll("[data-deck-open]").forEach((b)=>b.onclick=async()=>{
    const d = bewaardeDecks().find((x)=>String(x.id)===b.dataset.deckOpen); if(!d) return;
    huidigDeck = JSON.parse(JSON.stringify(d));
    await haalScryfallInfo(huidigDeck.cards.map((k)=>k.name));
    tekenBouwer(); toast("Deck geopend");
  });
  document.querySelectorAll("[data-deck-verwijder]").forEach((b)=>b.onclick=()=>{
    if (!confirm("Dit bewaarde deck verwijderen?")) return;
    bewaarDecksLijst(bewaardeDecks().filter((x)=>String(x.id)!==b.dataset.deckVerwijder));
    tekenBewaardeDecks();
  });
  if (typeof tekenExplore === "function") tekenExplore();
}
function deckTekst(deck=huidigDeck) {
  const regels = [];
  if (deck.name) regels.push(deck.name, "");
  if (deck.commander) regels.push("Commander", `1 ${deck.commander}`, "", "Deck");
  for (const k of deck.cards) {
    if (deck.commander && normNaam(k.name)===normNaam(deck.commander)) continue;
    regels.push(`${k.qty} ${k.name}`);
  }
  if (deck.commander) regels.push("", `Commander op EDHREC: ${edhrecCommanderUrl(deck.commander)}`);
  return regels.join("\n");
}
function deckCsv(deck=huidigDeck) {
  const match = matchDeck(deck.cards, scryfallCache);
  const regels = [["Aantal","Naam","In collectie","Ontbreekt","Prijs per kaart (€)","Type","Mana value"].join(",")];
  for (const r of match.regels)
    regels.push([r.nodig,r.name,r.inBezit,r.ontbreekt,r.prijs??"",r.type,r.cmc??""].map(csvVeld).join(","));
  return regels.join("\n");
}
async function deckExcelBlob(deck=huidigDeck) {
  const match = matchDeck(deck.cards, scryfallCache);
  const kop = ["Aantal","Naam","In collectie","Ontbreekt","Prijs per kaart (€)","Type","Mana value"];
  const data = match.regels.map((r)=>[r.nodig,r.name,r.inBezit,r.ontbreekt,r.prijs,r.type,r.cmc]);
  const cel = (r,c,v,stijl)=>{ const ref=kolomLetter(c)+r;
    if (v==null||v==="") return `<c r="${ref}"${stijl?` s="${stijl}"`:""}/>`;
    if (typeof v==="number") return `<c r="${ref}"${stijl?` s="${stijl}"`:""}><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${stijl?` s="${stijl}"`:""}><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`; };
  let sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${[9,42,13,11,17,34,12].map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>`;
  sheet += `<row r="1">`+kop.map((h,c)=>cel(1,c,h,1)).join("")+"</row>";
  data.forEach((rij,i)=>{ const r=i+2;
    sheet += `<row r="${r}">`+rij.map((v,c)=>cel(r,c,v,c===4?2:0)).join("")+"</row>"; });
  sheet += `</sheetData><autoFilter ref="A1:G${data.length+1}"/></worksheet>`;
  const blob = await maakXlsxBlobMetSheet(sheet, "Deck");
  return blob;
}
async function maakXlsxBlobMetSheet(sheetXml, sheetNaam) {
  return zipStore([
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlEsc(sheetNaam)}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="€#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFF5E9C8"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2B2148"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/></cellXfs></styleSheet>`],
    ["xl/worksheets/sheet1.xml", sheetXml],
  ]);
}
const deckBestandsnaam = () => (huidigDeck.name||huidigDeck.commander||"commander-deck")
  .toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"") || "commander-deck";

/* Commander-UI gebeurtenissen */
function openExtern(url) { window.open(url, "_blank", "noopener"); }
$("#edhrec-commander-knop").addEventListener("click", ()=>{
  const q=$("#edhrec-zoek").value.trim(); if(!q) return toast("Typ eerst een commander");
  openExtern(edhrecCommanderUrl(q)); });
$("#edhrec-kaart-knop").addEventListener("click", ()=>{
  const q=$("#edhrec-zoek").value.trim(); if(!q) return toast("Typ eerst een kaartnaam");
  openExtern(edhrecKaartUrl(q)); });
$("#edhrec-naar-deck").addEventListener("click", async ()=>{
  const q=$("#edhrec-zoek").value.trim(); if(!q) return toast("Typ eerst een commander");
  $("#deck-commander").value=q; await zetCommander(); });
$("#deck-match-knop").addEventListener("click", matchIngeplaktDeck);
$("#deck-bestand").addEventListener("change", async (e)=>{
  const bestand=e.target.files[0]; e.target.value=""; if(!bestand) return;
  const tekst=await bestand.text();
  if (/\.csv$/i.test(bestand.name) || /^[^,\n]*,/.test(tekst.split("\n")[0])) {
    const records=parseCsv(tekst);
    const naamKolom=Object.keys(records[0]||{}).find((k)=>/name|naam/i.test(k));
    const aantalKolom=Object.keys(records[0]||{}).find((k)=>/quantity|aantal|count/i.test(k));
    if (naamKolom) {
      $("#deck-import").value=records.filter((r)=>r[naamKolom])
        .map((r)=>`${parseInt(r[aantalKolom],10)||1} ${r[naamKolom]}`).join("\n");
    } else $("#deck-import").value=tekst;
  } else $("#deck-import").value=tekst;
  await matchIngeplaktDeck();
});
const VOORBEELD_DECK_TEKST = "Commander\n1 Sol Ring\n\nDeck\n1 Arcane Signet\n1 Command Tower\n10 Forest\n10 Island";
$("#deck-voorbeeld").addEventListener("click", async ()=>{
  $("#deck-import").value = VOORBEELD_DECK_TEKST;
  await matchIngeplaktDeck();
});
$("#deck-naar-bouwer").addEventListener("click", async ()=>{
  const parsed=parseDecklist($("#deck-import").value);
  if(!parsed.cards.length) return toast("Plak eerst een decklijst");
  huidigDeck={id:null,name:parsed.commander?parsed.commander+" deck":"Geïmporteerd deck",
    commander:parsed.commander||"",cards:parsed.cards};
  await haalScryfallInfo(parsed.cards.map((k)=>k.name));
  tekenBouwer(); toast("Deck staat in de bouwer");
});
async function zetCommander() {
  const naam=$("#deck-commander").value.trim(); if(!naam) return toast("Typ eerst een commander");
  await haalScryfallInfo([naam]);
  const info=scryfallCache[normNaam(naam)];
  const echteNaam=info?.name||naam;
  huidigDeck.commander=echteNaam;
  if(!huidigDeck.name) huidigDeck.name=echteNaam+" deck";
  if(!huidigDeck.cards.some((k)=>normNaam(k.name)===normNaam(echteNaam)))
    huidigDeck.cards.unshift({name:echteNaam,qty:1});
  const inCollectie=rows.filter((r)=>normNaam(r.name)===normNaam(echteNaam))
    .reduce((s,r)=>s+r.qty,0);
  $("#deck-commander-info").innerHTML =
    `${pipsHtml(info?.ci||[])} ${esc(info?.type||"")} · ${inCollectie?`heb je ${inCollectie}× in je collectie`:"niet in je collectie"} · `+
    `<a href="${edhrecCommanderUrl(echteNaam)}" target="_blank" rel="noopener">Bekijk op EDHREC ↗</a>`;
  tekenBouwer();
}
$("#deck-commander-zet").addEventListener("click", zetCommander);
$("#deck-naam").addEventListener("input", (e)=>{ huidigDeck.name=e.target.value; });
$("#deck-kaart-zoek").addEventListener("input", (e)=>{
  const q=e.target.value.trim().toLowerCase();
  const vak=$("#deck-zoek-resultaten");
  if(q.length<2){ vak.innerHTML=""; return; }
  const uniek=new Map();
  for(const r of rows) if(r.name.toLowerCase().includes(q) && !uniek.has(normNaam(r.name)))
    uniek.set(normNaam(r.name), r);
  const treffers=[...uniek.values()].slice(0,12);
  vak.innerHTML=treffers.length?treffers.map((r)=>`
    <button class="cmd-zoekrij" data-deck-voegtoe="${esc(r.name)}">
      <img loading="lazy" src="${artUrl(r.id,"small")}" alt="">
      <span>${esc(r.name)}<div class="sub">${esc(r.type||"")} · heb je ${rows.filter((x)=>normNaam(x.name)===normNaam(r.name)).reduce((s,x)=>s+x.qty,0)}×</div></span>
      <span class="rechts">${eur(r.price)} ＋</span></button>`).join("")
    :'<p class="telling">Niet in je collectie. Zoek ook op Scryfall met de knop hiernaast.</p>';
  vak.querySelectorAll("[data-deck-voegtoe]").forEach((b)=>
    b.onclick=()=>voegKaartAanDeckToe(b.dataset.deckVoegtoe));
});
$("#deck-scryfall-knop").addEventListener("click", async ()=>{
  const q=$("#deck-kaart-zoek").value.trim(); if(!q) return toast("Typ eerst een kaartnaam");
  const vak=$("#deck-zoek-resultaten"); vak.innerHTML='<p class="telling">Zoeken bij Scryfall…</p>';
  try{
    const res=await fetch("https://api.scryfall.com/cards/search?unique=cards&q="+
      encodeURIComponent(`name:"${q}"`),{headers:{Accept:"application/json"}});
    if(!res.ok) throw new Error(res.status);
    const data=await res.json();
    vak.innerHTML=data.data.slice(0,12).map((c)=>`
      <button class="cmd-zoekrij" data-deck-voegtoe="${esc(c.name)}">
        <img loading="lazy" src="${artUrl(c.id,"small")}" alt="">
        <span>${esc(c.name)}<div class="sub">${esc(c.type_line||"")} · via Scryfall</div></span>
        <span class="rechts">${eur(c.prices?.eur?Number(c.prices.eur):null)} ＋</span></button>`).join("");
    vak.querySelectorAll("[data-deck-voegtoe]").forEach((b)=>
      b.onclick=()=>voegKaartAanDeckToe(b.dataset.deckVoegtoe));
  }catch(e){ vak.innerHTML='<p class="telling">Zoeken mislukt. Heb je internet?</p>'; }
});
$("#deck-bewaar").addEventListener("click", ()=>{
  if(!huidigDeck.cards.length) return toast("Het deck is nog leeg");
  huidigDeck.name=$("#deck-naam").value.trim()||huidigDeck.commander||"Naamloos deck";
  const lijst=bewaardeDecks();
  if(huidigDeck.id){
    const i=lijst.findIndex((d)=>d.id===huidigDeck.id);
    if(i>=0) lijst[i]=JSON.parse(JSON.stringify(huidigDeck)); else lijst.push(JSON.parse(JSON.stringify(huidigDeck)));
  } else {
    huidigDeck.id=Date.now();
    lijst.push(JSON.parse(JSON.stringify(huidigDeck)));
  }
  bewaarDecksLijst(lijst); tekenBewaardeDecks(); toast("Deck bewaard in de app");
});
$("#deck-leeg").addEventListener("click", ()=>{
  huidigDeck={id:null,name:"",commander:"",cards:[]};
  $("#deck-commander-info").textContent=""; tekenBouwer();
});
$("#deck-deel-tekst").addEventListener("click", ()=>{
  if(!huidigDeck.cards.length) return toast("Het deck is nog leeg");
  deelBestand(new Blob([deckTekst()],{type:"text/plain"}), deckBestandsnaam()+".txt"); });
$("#deck-kopieer").addEventListener("click", async ()=>{
  if(!huidigDeck.cards.length) return toast("Het deck is nog leeg");
  try{ await navigator.clipboard.writeText(deckTekst()); toast("Decklijst gekopieerd"); }
  catch(e){ toast("Kopiëren kan hier niet; gebruik Deel decklijst"); } });
$("#deck-export-txt").addEventListener("click", ()=>{
  downloadBlob(new Blob([deckTekst()],{type:"text/plain"}), deckBestandsnaam()+".txt"); });
$("#deck-export-csv").addEventListener("click", ()=>{
  downloadBlob(new Blob([deckCsv()],{type:"text/csv"}), deckBestandsnaam()+".csv"); });
$("#deck-export-excel").addEventListener("click", async ()=>{
  downloadBlob(await deckExcelBlob(), deckBestandsnaam()+".xlsx"); toast("Excel-deck geëxporteerd"); });
$("#deck-ontbrekend-export").addEventListener("click", ()=>{
  const match=matchDeck(huidigDeck.cards, scryfallCache);
  if(!match.ontbrekend.length) return toast("Je hebt alle kaarten al");
  const tekst=match.ontbrekend.map((r)=>`${r.ontbreekt} ${r.name}`).join("\n")+
    `\n\nTotaal ontbrekend: ${match.ontbrekendAantal} kaarten, ongeveer ${eur(match.ontbrekendPrijs)} (Cardmarket-trend via Scryfall).`;
  downloadBlob(new Blob([tekst],{type:"text/plain"}), deckBestandsnaam()+"-ontbrekend.txt"); });
/* ---------- Explore ----------
   Eigen Explore-tabblad in de geest van een decksite, geen kopie van
   Moxfield: hun ontwerp en deckdatabase zijn van hen en er is geen
   officiële publieke API, dus de app scrape't of trekt niets leeg.
   Decks hier komen van de gebruiker zelf: eigen bewaarde decks en
   decklijsten die hij plakt of importeert. Live zoeken opent Moxfield
   en EDHREC in de browser. Kaartinfo, art en prijzen komen van
   Scryfall en de eigen collectie. */
const moxfieldExploreUrl = (q) => "https://moxfield.com/decks/public" +
  (q ? "?filter=" + encodeURIComponent(q) : "");
function exploreImportDecks() {
  try { return JSON.parse(localStorage.getItem("magic-explore-decks") || "[]"); }
  catch (e) { return []; }
}
function bewaarExploreDecks(lijst) {
  try { localStorage.setItem("magic-explore-decks", JSON.stringify(lijst)); } catch (e) {}
}
function voorbeeldDeck() {
  const parsed = parseDecklist(VOORBEELD_DECK_TEKST);
  return {id: "voorbeeld", bron: "voorbeeld", maker: "Voorbeeld",
    name: (parsed.commander || "Voorbeeld") + " (voorbeeld)",
    commander: parsed.commander, formaat: "Commander", bracket: "",
    cards: parsed.cards, toegevoegdOp: 0};
}
function alleExploreDecks() {
  const eigen = bewaardeDecks().map((d) => ({...d, bron: "mijn", maker: "Ik",
    formaat: d.formaat || "Commander", bracket: d.bracket || "",
    toegevoegdOp: d.toegevoegdOp || d.id || 0}));
  const geimporteerd = exploreImportDecks().map((d) => ({...d, bron: "geimporteerd"}));
  return [...eigen, ...geimporteerd, voorbeeldDeck()];
}
function exploreMatch(deck) { return matchDeck(deck.cards || [], scryfallCache); }
function filterExploreDecks(decks, {zoek = "", formaat = "", bracket = "", bron = "", sorteer = "nieuw"} = {}) {
  const q = normNaam(zoek);
  const uit = decks.filter((d) => {
    if (formaat && (d.formaat || "Commander") !== formaat) return false;
    if (bracket === "onbekend" && d.bracket) return false;
    if (bracket && bracket !== "onbekend" && String(d.bracket || "") !== bracket) return false;
    if (bron && d.bron !== bron) return false;
    if (q) {
      const hooi = [d.name, d.commander, d.maker,
        ...(d.cards || []).map((k) => k.name)].map(normNaam).join("\n");
      if (!hooi.includes(q)) return false;
    }
    return true;
  }).map((d) => ({deck: d, match: exploreMatch(d)}));
  const pct = (x) => x.match.totaal ? x.match.heb / x.match.totaal : 0;
  if (sorteer === "bezit") uit.sort((a, b) => pct(b) - pct(a) || b.match.heb - a.match.heb);
  else if (sorteer === "ontbrekend") uit.sort((a, b) =>
    a.match.ontbrekendPrijs - b.match.ontbrekendPrijs);
  else if (sorteer === "naam") uit.sort((a, b) =>
    String(a.deck.name || "").localeCompare(String(b.deck.name || "")));
  else uit.sort((a, b) => (b.deck.toegevoegdOp || 0) - (a.deck.toegevoegdOp || 0));
  return uit;
}
function commanderArtId(deck) {
  const naam = deck.commander || deck.cards?.[0]?.name || "";
  const rij = rows.find((r) => normNaam(r.name) === normNaam(naam) ||
    normNaam(voorNaam(r.name)) === normNaam(voorNaam(naam)));
  return rij?.id || scryfallCache[normNaam(naam)]?.id ||
    scryfallCache[normNaam(voorNaam(naam))]?.id || null;
}
function commanderCi(deck) {
  const naam = deck.commander || "";
  const rij = rows.find((r) => normNaam(r.name) === normNaam(naam));
  return rij?.ci || scryfallCache[normNaam(naam)]?.ci || [];
}
const BRON_LABEL = {mijn: "Mijn deck", geimporteerd: "Geïmporteerd", voorbeeld: "Voorbeeld"};
function exploreDeckHtml({deck, match}) {
  const artId = commanderArtId(deck);
  const pct = match.totaal ? Math.round(match.heb / match.totaal * 100) : 0;
  const datum = deck.toegevoegdOp
    ? new Date(deck.toegevoegdOp).toLocaleDateString("nl-NL") : "";
  return `<div class="exp-deck" data-explore-open="${esc(deck.bron)}:${esc(deck.id)}"
      role="button" tabindex="0" aria-label="${esc(deck.name || "Deck")} openen in Commander">
    <div class="exp-art">
      ${artId ? `<img loading="lazy" src="${artUrl(artId, "art_crop")}" alt="">`
              : '<div class="exp-art-leeg">♛</div>'}
      <div class="exp-badges">
        <span class="exp-badge">${esc(deck.formaat || "Commander")}</span>
        ${deck.bracket ? `<span class="exp-badge">Bracket ${esc(deck.bracket)}</span>` : ""}
        <span class="exp-badge bron">${esc(BRON_LABEL[deck.bron] || deck.bron)}</span>
      </div>
    </div>
    <div class="exp-info">
      <div class="exp-naam">${esc(deck.name || "Naamloos deck")}</div>
      <div class="exp-commander">${pipsHtml(commanderCi(deck))}
        <span>${esc(deck.commander || "geen commander")}</span></div>
      <div class="exp-maker">door ${esc(deck.maker || "onbekend")}${datum ? " · " + datum : ""} · ${match.totaal} kaarten</div>
      <div class="exp-match">
        <div class="exp-balk"><div class="exp-balk-vulling" style="width:${pct}%"></div></div>
        <div class="exp-match-tekst"><strong>${match.heb} van ${match.totaal} in bezit (${pct}%)</strong>${
          match.ontbrekendAantal
            ? ` · ontbreekt ${match.ontbrekendAantal} voor ± ${eur(match.ontbrekendPrijs)}`
            : " · compleet in je collectie 🎉"}</div>
      </div>
      <div class="exp-acties">
        <button class="knop primair klein" data-explore-open-knop="${esc(deck.bron)}:${esc(deck.id)}">Open in Commander</button>
        ${deck.bron === "geimporteerd"
          ? `<button class="knop gevaar klein" data-explore-verwijder="${esc(deck.id)}">Verwijder</button>` : ""}
      </div>
    </div>
  </div>`;
}
function tekenExplore() {
  const opties = {
    zoek: $("#explore-zoek").value, formaat: $("#explore-formaat").value,
    bracket: $("#explore-bracket").value, bron: $("#explore-bron").value,
    sorteer: $("#explore-sorteer").value,
  };
  const uit = filterExploreDecks(alleExploreDecks(), opties);
  $("#explore-grid").innerHTML = uit.map(exploreDeckHtml).join("");
  $("#explore-leeg").hidden = uit.length > 0;
  $("#explore-telling").textContent =
    `${uit.length} ${uit.length === 1 ? "deck" : "decks"} in Explore`;
  document.querySelectorAll("[data-explore-open]").forEach((el) => {
    el.addEventListener("click", () => openExploreDeck(el.dataset.exploreOpen));
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault(); openExploreDeck(el.dataset.exploreOpen);
      }
    });
  });
  document.querySelectorAll("[data-explore-verwijder]").forEach((el) =>
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      const deck = exploreImportDecks().find((d) => String(d.id) === el.dataset.exploreVerwijder);
      if (!confirm(`"${deck?.name || "Dit deck"}" verwijderen uit Explore?`)) return;
      bewaarExploreDecks(exploreImportDecks().filter(
        (d) => String(d.id) !== el.dataset.exploreVerwijder));
      tekenExplore(); toast("Deck verwijderd uit Explore");
    }));
  // Art voor commanders die niet in de collectie zitten rustig bijhalen.
  const zonderArt = [...new Set(uit.map((x) => x.deck.commander).filter(Boolean))]
    .filter((n) => !commanderArtId({commander: n, cards: []}));
  if (zonderArt.length) haalScryfallInfo(zonderArt).then(() => {
    if (zonderArt.some((n) => commanderArtId({commander: n, cards: []}))) tekenExplore();
  });
}
async function openExploreDeck(sleutel) {
  const [bron, ...rest] = String(sleutel).split(":");
  const id = rest.join(":");
  const deck = alleExploreDecks().find(
    (d) => d.bron === bron && String(d.id) === id);
  if (!deck) return;
  huidigDeck = {id: bron === "mijn" ? deck.id : null,
    name: deck.name || "", commander: deck.commander || "",
    cards: JSON.parse(JSON.stringify(deck.cards || []))};
  $("#deck-import").value = (deck.commander
    ? "Commander\n1 " + deck.commander + "\n\nDeck\n" : "") +
    huidigDeck.cards.filter((k) => normNaam(k.name) !== normNaam(deck.commander || ""))
      .map((k) => `${k.qty} ${k.name}`).join("\n");
  document.querySelector('[data-tab="commander"]').click();
  await haalScryfallInfo(huidigDeck.cards.map((k) => k.name));
  tekenBouwer();
  await matchIngeplaktDeck();
  toast(`"${deck.name || "Deck"}" staat gematcht in Commander`);
}
function voegExploreDeckToe({naam, maker, formaat, bracket, tekst}) {
  const parsed = parseDecklist(tekst);
  if (!parsed.cards.length) return null;
  const deck = {
    id: Date.now(), name: (naam || "").trim() ||
      (parsed.commander ? parsed.commander + " deck" : "Geïmporteerd deck"),
    maker: (maker || "").trim() || "onbekend",
    commander: parsed.commander || "", formaat: formaat || "Commander",
    bracket: bracket || "", cards: parsed.cards, toegevoegdOp: Date.now(),
  };
  bewaarExploreDecks([deck, ...exploreImportDecks()]);
  return deck;
}
["explore-zoek", "explore-formaat", "explore-bracket", "explore-bron", "explore-sorteer"]
  .forEach((id) => $("#" + id).addEventListener("input", tekenExplore));
$("#explore-moxfield-knop").addEventListener("click", () => {
  const q = $("#explore-live-zoek").value.trim();
  openExtern(moxfieldExploreUrl(q));
});
$("#explore-edhrec-knop").addEventListener("click", () => {
  const q = $("#explore-live-zoek").value.trim();
  if (!q) return toast("Typ eerst een commander");
  openExtern(edhrecCommanderUrl(q));
});
$("#explore-toevoegen-knop").addEventListener("click", async () => {
  const deck = voegExploreDeckToe({
    naam: $("#explore-nieuw-naam").value, maker: $("#explore-nieuw-maker").value,
    formaat: $("#explore-nieuw-formaat").value,
    bracket: $("#explore-nieuw-bracket").value,
    tekst: $("#explore-nieuw-lijst").value,
  });
  if (!deck) return toast("Plak eerst een decklijst");
  $("#explore-status").textContent = "Deck toegevoegd, kaartinfo ophalen bij Scryfall…";
  await haalScryfallInfo(deck.cards.map((k) => k.name));
  $("#explore-nieuw-lijst").value = "";
  $("#explore-status").textContent =
    `"${deck.name}" staat in Explore met ${deck.cards.reduce((s, k) => s + k.qty, 0)} kaarten.`;
  tekenExplore(); toast("Deck toegevoegd aan Explore");
});
$("#explore-bestand").addEventListener("change", async (e) => {
  const bestand = e.target.files[0]; e.target.value = "";
  if (!bestand) return;
  const tekst = await bestand.text();
  if (/\.csv$/i.test(bestand.name) || /^[^,\n]*,/.test(tekst.split("\n")[0])) {
    const records = parseCsv(tekst);
    const naamKolom = Object.keys(records[0] || {}).find((k) => /name|naam/i.test(k));
    const aantalKolom = Object.keys(records[0] || {}).find((k) => /quantity|aantal|count/i.test(k));
    $("#explore-nieuw-lijst").value = naamKolom
      ? records.filter((r) => r[naamKolom])
          .map((r) => `${parseInt(r[aantalKolom], 10) || 1} ${r[naamKolom]}`).join("\n")
      : tekst;
  } else $("#explore-nieuw-lijst").value = tekst;
  if (!$("#explore-nieuw-naam").value)
    $("#explore-nieuw-naam").value = bestand.name.replace(/\.(txt|csv)$/i, "");
  toast("Bestand geladen; tik op Voeg toe aan Explore");
});
window.MagicExplore = {alleExploreDecks, filterExploreDecks, voegExploreDeckToe,
  openExploreDeck, tekenExplore, moxfieldExploreUrl, voorbeeldDeck};
tekenExplore();

window.MagicCommander = {parseDecklist, matchDeck, deckStatistieken, edhrecSlug,
  edhrecCommanderUrl, edhrecKaartUrl, deckWaarschuwingen, deckTekst, deckCsv,
  zetHuidigDeck:(d)=>{huidigDeck=d;}, huidigDeck:()=>huidigDeck};
tekenBouwer();

start();
