<img src="public/assets/mark.svg" alt="" width="56">

# QS-Check

**Qualitätssicherung im Browser – Toleranzen berechnen, Zeichnungen stempeln, PDF-Inhalte übernehmen.**

QS-Check ist eine statische Webanwendung. Alle Daten bleiben im Browser: keine Konten, keine Datenbank, keine Telemetrie. PDF- und Word-Dateien werden lokal verarbeitet, Exporte als Dateien heruntergeladen. Live: <https://qscheck.pages.dev/>

## Module

| Modul | Funktion |
| --- | --- |
| Toleranzrechner | Unter- und Obergrenze aus Nennmaß und Abmaßen bestimmen oder Grenzmaße direkt eingeben, mit Toleranzband-Grafik |
| Erstbemusterung | Kompletter Bemusterungsprozess als Vorgang – siehe unten |
| PDF-Extractor | PDF-Text oder lokal erkannten Scantext (Deutsch/Englisch) markieren und in Tabellen, Textblöcke oder eine vorhandene Word-Datei übernehmen |

## Erstbemusterung nach PPAP und VDA Band 2

QS-Check führt die Erstbemusterung vom Auftrag der Technik bis zur Serienfreigabe. Der Ablauf folgt der neuen QS-Organisation mit zwei Prüfpunkten, die Lücken abfangen, bevor sie die Vorlage aufhalten:

| Schritt | Bahn | Inhalt |
| --- | --- | --- |
| Details klären – Auftrag ausfüllen | Technik | Teil, Zeichnung/Index, gestempelte Merkmale, Nachweisanforderung, Termine, Klärungspunkte |
| **Prüfpunkt 1 – Auftrag vollständig?** | QS | Prüfliste; *nein* → mit Begründung zurück an die Technik |
| Muster bestellen mit Nachweisliste | Technik | Nachweisliste (PDF/Excel), gestempelte Zeichnung, Merkmalliste zum Ausfüllen (Excel) |
| Muster liefern mit allen Nachweisen | Lieferant | Eingang und Stückzahl erfassen, Messwerte aus der Excel-Liste übernehmen |
| **Prüfpunkt 2 – Lieferung vollständig?** | QS | Muster und alle vorzulegenden Nachweise; *nein* → Nachforderung (PDF) mit neuer Frist |
| Prüfen, vorlegen – Rückmeldetermin nennen | QS | Prüfbericht, Vorlagedeckblatt, Rückmeldetermin |
| Entscheiden über die Freigabe | Kunde | erteilt / mit Auflagen / *nicht erteilt* → erneut prüfen und vorlegen |
| Serie freigeben – Prüfplan anlegen | QS | Prüfplan Serie (Excel) als Vorlage für Babtec |

Jeder Schritt wird mit Datum und Person im Verlauf protokolliert; „Schritt zurück“ nimmt den letzten Schritt zurück.

**PPAP / VDA 2:** Verfahren und Vorlagestufe (PPAP Level 1–5, VDA 2 Stufe 1–3) bestimmen die Vorgabe für 24 Nachweiselemente (die 18 PPAP-Elemente plus VDA-Ergänzungen wie IMDS, Kennzeichnung, Verpackung, Kapazität, Selbstbeurteilung) als *vorlegen*, *hinterlegen* oder *entfällt*. Die Vorgaben sind an die Regelwerke angelehnt und je Vorgang änderbar. Je Element werden Verantwortlicher, Termin, Eingang, Bewertung und „in Babtec angelegt“ verfolgt.

**Babtec bleibt führend:** Alle Nachweise werden in Babtec angelegt. QS-Check erstellt ausschließlich PDF- und Excel-Dokumente, deren Dateinamen mit der Babtec-Vorgangsnummer beginnen:

- PDF: Bemusterungsauftrag, Nachweisliste, Nachforderung, Prüfbericht, Vorlagedeckblatt (angelehnt an Deckblatt PPF-Bericht bzw. PSW, mit Feld für die Kundenentscheidung), gestempelte Zeichnung
- Excel: Nachweisliste, Merkmalliste zum Ausfüllen für den Lieferanten (wird wieder eingelesen), Merkmalliste mit Messwerten, Prüfplan Serie

Welche Importe in Babtec eingerichtet sind, legt die Babtec-Administration fest; ohne Import werden die Dateien als Dokumente zum Vorgang abgelegt.

**Zusammenarbeit:** Da jede Person nur im eigenen Browser speichert, erstellt „Weitergeben“ eine Austauschdatei (`.qscheck.json`) mit Zeichnung und Ablauf. Technik bzw. QS öffnen sie über „Datei öffnen“; beim Öffnen wird der Stand verglichen und vor dem Ersetzen nachgefragt. Es gibt keine gleichzeitige Bearbeitung.

## Oberfläche

- Seitenleiste mit Modulen, Übersicht mit Entwurfsstand je Modul und Speicherbelegung.
- Befehlspalette (<kbd>Strg</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd>) für Navigation, Sicherung und Darstellung; <kbd>Alt</kbd>+<kbd>1</kbd>–<kbd>3</kbd> öffnet die Module direkt.
- Hell-, Dunkel- und Systemdarstellung; Zeichnungen bleiben auch im Dunkelmodus auf weißem Papier.
- Automatisches Speichern mit Statusanzeige, mobil nutzbar.
- Vollständige **Sicherung** aller QS-Check-Daten als JSON-Datei und Import auf einem anderen Gerät oder Browser.

## Lokal ausführen

Voraussetzungen sind Node.js 24 und pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

[Lokale Vorschau öffnen](http://127.0.0.1:4186/)

## Test und Build

```sh
pnpm test
pnpm build
```

Der Build erzeugt in `dist/` die statische Website einschließlich der Browserbibliotheken. Mit `pnpm dev --dist` lässt sich das fertige Build lokal prüfen. [GitHub und Cloudflare Pages einrichten](docs/github-veroeffentlichung.md)

## Datenhaltung

- Entwürfe, Bemusterungen und Einstellungen liegen im lokalen Browserprofil (`localStorage`, Schlüsselpräfix `qs-check:v1:`). Zeichnungen und Nachweis-Dateien liegen im lokalen Dateispeicher des Browsers (`IndexedDB`, Datenbank `qs-check-files`).
- Zeichnungsentwürfe früherer Versionen werden beim ersten Öffnen automatisch in Bemusterungen übernommen; die PDF wird dann einmal erneut geöffnet. Bereits abgeschlossene Bemusterungen der Vorversion gelten als an Babtec übergeben.
- Sicherungen (JSON) enthalten alle Eingaben sowie Zeichnungen und Nachweise.
- Domain, Browser und Browserprofil bestimmen den Speicherbereich. Für einen Umzug unter „Daten & Datenschutz“ oder in der Übersicht eine Sicherung exportieren und am neuen Ort importieren. Sicherungen sind unverschlüsselt.
- Das Löschen von Website-Daten oder private Sitzungen können Eingaben entfernen. Es gibt keine Serversicherung.
- Beim Abruf der Website fallen technische Verbindungsdaten beim Hostinganbieter (Cloudflare Pages) an.

## Drittanbieterkomponenten

[Lizenzhinweise zu den ausgelieferten Komponenten](public/third-party-notices.txt)
