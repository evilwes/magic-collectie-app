# 🃏 Magic Collectie

Een gratis app om je eigen **Magic: The Gathering**-collectie bij te houden,
voor **Windows** en **Mac**. De app start helemaal leeg: jij voegt je eigen
kaarten toe. Je collectie staat alleen op jouw apparaat; er is geen account
nodig en er wordt niets naar iemand anders gestuurd.

## ⬇️ Downloaden

| Apparaat | Download | Vereist |
|---|---|---|
| 🪟 Windows | **[MagicCollectie-1.2.0-windows.exe](https://github.com/evilwes/magic-collectie-app/releases/download/v1.2.0/MagicCollectie-1.2.0-windows.exe)** | Windows 10 of 11 (64-bit) |
| 🍎 Mac | **[MagicCollectie-1.2.0-macos-arm64.dmg](https://github.com/evilwes/magic-collectie-app/releases/download/v1.2.0/MagicCollectie-1.2.0-macos-arm64.dmg)** | Mac met Apple Silicon (M1 of nieuwer), macOS 13 of nieuwer |

Alle versies staan ook op de [Releases-pagina](https://github.com/evilwes/magic-collectie-app/releases).

## ✨ Wat kan de app?

- 📚 **Je collectie** met officiële kaart-art, zoeken en filteren op kleur,
  set, zeldzaamheid en foil
- 💶 **Prijzen** per kaart en de totale waarde van je collectie
  (Cardmarket-trendprijs via Scryfall)
- ➕ **Kaarten toevoegen** via zoeken op naam, of je bestaande collectie
  importeren als CSV (bijvoorbeeld uit ManaBox)
- ♛ **Commander-tabblad**: plak een decklijst (bijvoorbeeld van EDHREC,
  Archidekt of Moxfield) en zie meteen welke kaarten je al hebt, wat
  ontbreekt en wat dat kost. Bouw ook je eigen decks en deel ze als tekst,
  CSV of Excel
- 📊 **Exporteren** naar Excel (.xlsx) of CSV
- ☁️ **Back-up in je eigen cloud**: kies zelf een back-upmap in OneDrive,
  Google Drive, Dropbox of iCloud Drive (Mac). De app schrijft daar
  automatisch een back-up; jouw cloudprogramma synchroniseert die map.
  Geen account of wachtwoord in de app

## 🪟 Installeren op Windows

1. Download `MagicCollectie-1.2.0-windows.exe`.
2. Dubbelklik op het bestand. Er hoeft niets geïnstalleerd te worden.
3. **Windows-waarschuwing (SmartScreen):** Windows zegt waarschijnlijk
   *"Windows heeft uw pc beveiligd"* en dat de app van een onbekende
   uitgever komt. Dat klopt: de app is zelfgebouwd en niet door Microsoft
   ondertekend. Klik op **Meer informatie** en daarna op **Toch uitvoeren**.
   Daarna start de app gewoon. Dit hoef je maar één keer te doen.

## 🍎 Installeren op Mac

1. Download `MagicCollectie-1.2.0-macos-arm64.dmg` en open hem.
2. Sleep **Magic Collectie** naar de map **Programma's**.
3. **Eerste start:** klik met de rechtermuisknop (of Ctrl-klik) op de app en
   kies **Open**, bevestig daarna nog een keer met **Open**. Zie je alleen
   een melding dat de app niet geopend kan worden, ga dan naar
   **Systeeminstellingen → Privacy en beveiliging** en klik bij de melding
   over Magic Collectie op **Open toch**. Dit komt omdat de app zelfgebouwd
   is en niet door Apple is genotariseerd; je hoeft het maar één keer te doen.

## 🚀 Je eerste kaart toevoegen

1. Ga naar het tabblad **Toevoegen**.
2. Typ de kaartnaam (bijvoorbeeld `Lightning Bolt`) en klik **Zoek**.
3. Kies de printing (set) die jij hebt en voeg hem toe. Aantal en foil kun
   je daarna in de kaart zelf aanpassen.

Heb je je collectie al ergens staan? Exporteer daar een CSV-bestand en ga in
de app naar **Meer → Importeer CSV**.

## ☁️ Back-up in je eigen cloud

Je kiest zelf waar je back-up staat:

- **Windows:** maak in OneDrive, Google Drive of Dropbox een map
  `Magic Collectie`. Ga in de app naar **Meer → Kies back-upmap…** en kies
  die map. Na elke wijziging werkt de app de back-up automatisch bij.
  Op een andere pc: kies dezelfde cloudmap en druk op
  **Terugzetten uit back-up**.
- **Mac:** ga naar **Meer → iCloud-back-up** en druk op
  **Back-up naar iCloud**. De back-up komt in **iCloud Drive → Magic
  Collectie** en staat zo op al je Macs. Terugzetten kan met
  **Terugzetten uit iCloud**.

Liever handmatig? **Meer → Excel (.xlsx)** of **CSV (ManaBox)** exporteert je
hele collectie als één bestand.

## 💬 Vragen of problemen?

Loop je ergens tegenaan, werkt iets niet of heb je een idee voor de app?
Laat het weten, dan kijken we ernaar:

- 📧 **Mail:** [slaaf@muse.ai](mailto:slaaf@muse.ai) — voor vragen en info,
  geen GitHub-account nodig
- 🐛 **GitHub Issues:** [meld een probleem of wens](https://github.com/evilwes/magic-collectie-app/issues)
  — handig als je een GitHub-account hebt; je melding is dan openbaar zichtbaar

## Goed om te weten

- Internet is nodig voor kaart-art, prijzen en zoeken. Je collectie zelf
  staat lokaal op je apparaat.
- Prijzen zijn de Cardmarket-trendprijs via [Scryfall](https://scryfall.com),
  geen live notering van Cardmarket zelf.
- Dit is een **niet-officiële fan-app**, niet verbonden aan Wizards of the
  Coast of ManaBox. Magic: The Gathering is een handelsmerk van Wizards of
  the Coast.
- De broncode staat in deze repo (`windows/` en `mac/`); de downloads worden
  automatisch gebouwd met GitHub Actions.
