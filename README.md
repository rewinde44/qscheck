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

## Erstbemusterung: Nachweis-Toolbox nach PPAP und VDA Band 2

Den Ablauf der Bemusterung steuert **Babtec**. QS-Check dient ausschließlich dazu, die Nachweise zu erstellen, die anschließend in Babtec hochgeladen und dort dokumentiert werden.

Je Bemusterung werden Teiledaten und die gestempelte Zeichnung einmal erfasst. Unter **Übersicht** wählst du Verfahren (PPAP Level 1–5 oder VDA 2 Stufe 1–3) und die Werkzeuge, mit denen du Nachweise erstellen möchtest; die Vorauswahl richtet sich nach den vorzulegenden Elementen der Stufe. Jedes ausgewählte Werkzeug erscheint als eigener Reiter und erstellt seine Nachweise einzeln:

| Werkzeug | PPAP-Element / VDA 2 | Ausgabe |
| --- | --- | --- |
| Deckblatt & Nachweisübersicht | 18 PSW, Deckblatt PPF-Bericht, Selbstbeurteilung | PDF, Excel |
| Maßprüfung & gestempelte Zeichnung | 1 Zeichnung, 9 Maßprüfung | PDF, Excel, **Q-DAS (.dfq)**, Merkmalliste zum Ausfüllen (wieder einlesbar) |
| Werkstoff- & Funktionsprüfung | 10 Werkstoff/Funktion, 12 Prüflabor | PDF, Excel |
| Aussehen & Haptik (AAR) | 13 Aussehen | PDF |
| Prozessfähigkeit | 11 Prozessfähigkeit (Pp/Ppk, Cp/Cpk, Diagramme) | PDF, Excel, **Q-DAS (.dfq)** |
| Prüfmittel & Messsystemanalyse | 8 MSA (Verfahren 1, Cg/Cgk), 16 Prüfmittel | PDF, Excel |
| Prozessablauf & Produktionslenkungsplan | 5 Prozessablauf, 7 Control Plan | PDF, Excel |
| Musterkennzeichnung & Referenzmuster | 14 Muster, 15 Referenzmuster, VDA Kennzeichnung | Etiketten (PDF), Musterbegleitschein (PDF) |
| Änderungen & Kundenanforderungen | 2 Änderungen, 3 techn. Freigabe, 17 kundenspez. Anforderungen | PDF |

Zusammengehörige Elemente sind in einem Werkzeug zusammengefasst. Der **Bemusterungsbericht** fasst die PDF-Nachweise aller ausgewählten Werkzeuge in einer Datei zusammen. Nachweise aus anderen Systemen (FMEA, IMDS, Verpackung, Kapazität) werden nur mit Stand und Referenz erfasst und erscheinen in der Nachweisübersicht des Deckblatts. Dateinamen beginnen mit der Babtec-Vorgangsnummer.

Die Formulare sind inhaltlich an PSW/AAR (PPAP) bzw. Deckblatt PPF-Bericht (VDA 2) angelehnt, verwenden aber ein eigenes Layout. Welche Importe (Excel, Q-DAS) in Babtec eingerichtet sind, legt die Babtec-Administration fest; ohne Import werden die Dateien als Dokumente zum Vorgang abgelegt.

**Zusammenarbeit:** Da jede Person nur im eigenen Browser speichert, erstellt „Weitergeben“ eine Austauschdatei (`.qscheck.json`) mit Zeichnung und allen Eingaben; beim Öffnen wird der Stand verglichen und vor dem Ersetzen nachgefragt. Es gibt keine gleichzeitige Bearbeitung.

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
