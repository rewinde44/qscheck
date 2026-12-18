<img src="public/assets/mark.svg" alt="" width="56">

# QS-Check

**Qualitätssicherung im Browser – Toleranzen berechnen, Zeichnungen stempeln, PDF-Inhalte übernehmen.**

QS-Check ist eine statische Webanwendung. Alle Daten bleiben im Browser: keine Konten, keine Datenbank, keine Telemetrie. PDF- und Word-Dateien werden lokal verarbeitet, Exporte als Dateien heruntergeladen. Live: <https://qscheck.pages.dev/>

## Module

| Modul | Funktion |
| --- | --- |
| Toleranzrechner | Unter- und Obergrenze aus Nennmaß und Abmaßen bestimmen oder Grenzmaße direkt eingeben, mit Toleranzband-Grafik |
| Erstbemusterung | PDF-Zeichnungen stempeln, Maße erkennen, Merkmale samt Zeichnungsmaß und Messwerten erfassen und als gestempelte PDF, Excel oder Q-DAS exportieren |
| PDF-Extractor | PDF-Text oder lokal erkannten Scantext (Deutsch/Englisch) markieren und in Tabellen, Textblöcke oder eine vorhandene Word-Datei übernehmen |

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

- Entwürfe und Einstellungen liegen im lokalen Browserprofil (`localStorage`, Schlüsselpräfix `qs-check:v1:`). Bestehende Daten früherer Versionen werden unverändert weiterverwendet.
- Domain, Browser und Browserprofil bestimmen den Speicherbereich. Für einen Umzug unter „Daten & Datenschutz“ oder in der Übersicht eine Sicherung exportieren und am neuen Ort importieren. Sicherungen sind unverschlüsselt.
- Das Löschen von Website-Daten oder private Sitzungen können Eingaben entfernen. Es gibt keine Serversicherung.
- Beim Abruf der Website fallen technische Verbindungsdaten beim Hostinganbieter (Cloudflare Pages) an.

## Drittanbieterkomponenten

[Lizenzhinweise zu den ausgelieferten Komponenten](public/third-party-notices.txt)
