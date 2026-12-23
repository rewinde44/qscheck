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

## Erstbemusterung

Jede Bemusterung ist ein Vorgang mit Nummer (`EMP-Jahr-lfd. Nr.`), Status, Fälligkeit und Fortschritt. Die Übersicht zeigt offene, überfällige und entscheidungsreife Vorgänge; Suche nach Teilenummer, Bezeichnung oder Lieferant.

1. **Stammdaten** – Teil, Zeichnung/Index, Werkstoff, Anlass, Vorlagestufe, Prüflinge je Merkmal, Eingang, Termin, Prüfer/in, Lieferant, Bestellung, Lieferschein, Charge.
2. **Zeichnung & Merkmale** – PDF-Zeichnung stempeln, Maße automatisch erkennen, Toleranzen und Prüfmittel je Merkmal. Die Zeichnung wird mit dem Vorgang lokal gespeichert.
3. **Messwerte** – Tabelle Merkmale × Prüflinge mit sofortiger i.O./n.i.O.-Bewertung, Mittelwert, Standardabweichung und Cpk (ab 5 Werten); Enter-Navigation und Einfügen aus Excel.
4. **Prüfumfang** – Checkliste je Vorlagestufe (Werkstoff, Funktion, Optik, Kennzeichnung, Materialdaten, Prozessnachweise …) mit Status, Hinweis und angehängten Nachweisen.
5. **Abweichungen** – n.i.O.-Merkmale und -Prüfungen werden vorgeschlagen; Maßnahme, Verantwortlich, Termin, Status.
6. **Entscheidung** – Prüfstand mit offenen Punkten, Vorschlag, Freigabe / Freigabe mit Auflagen / Ablehnung, Abschluss mit Name und Datum, Nachbemusterung mit einem Klick.

Exporte: **Erstmusterprüfbericht (PDF)** mit Deckblatt, Merkmalliste, Prüfumfang, Abweichungen, Unterschriftsfeldern und gestempelter Zeichnung; gestempelte Zeichnung, Merkmalliste (Excel) und Q-DAS (.dfd/.dfq).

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
- Zeichnungsentwürfe früherer Versionen werden beim ersten Öffnen automatisch in Bemusterungen übernommen; die PDF wird dann einmal erneut geöffnet.
- Sicherungen (JSON) enthalten alle Eingaben sowie Zeichnungen und Nachweise.
- Domain, Browser und Browserprofil bestimmen den Speicherbereich. Für einen Umzug unter „Daten & Datenschutz“ oder in der Übersicht eine Sicherung exportieren und am neuen Ort importieren. Sicherungen sind unverschlüsselt.
- Das Löschen von Website-Daten oder private Sitzungen können Eingaben entfernen. Es gibt keine Serversicherung.
- Beim Abruf der Website fallen technische Verbindungsdaten beim Hostinganbieter (Cloudflare Pages) an.

## Drittanbieterkomponenten

[Lizenzhinweise zu den ausgelieferten Komponenten](public/third-party-notices.txt)
