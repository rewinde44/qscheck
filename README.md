# QS-Check

QS-Check ist eine statische Browseranwendung für die Qualitätssicherung.

| Modul | Funktion |
| --- | --- |
| Toleranzrechner | Unter- und Obergrenze aus Nennmaß und Abmaßen bestimmen oder Grenzmaße direkt eingeben |
| Erstbemusterung | PDF-Zeichnungen stempeln, Merkmale samt Zeichnungsmaß und Messwerten erfassen und als PDF, Excel oder Q-DAS exportieren |
| PDF-Extractor | PDF-Text oder lokal erkannten Scantext prüfen und in Tabellen, Textblöcke oder eine vorhandene Word-Datei übernehmen |

Die bereitgestellte Fassung verwendet vom Nutzer eingegebene Abmaße und Grenzmaße. Die PDF-Texterkennung enthält Modelle für Deutsch und Englisch. In der vereinfachten Word-Ansicht lassen sich Felder, Absätze und Tabellen im Haupttext einer `.docx` befüllen. Der Word-Download erstellt eine ausgefüllte Kopie.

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

Die Anwendung speichert Entwürfe und Einstellungen im lokalen Browserprofil. PDF- und Word-Dateien werden im Browser verarbeitet. Exporte werden als Dateien heruntergeladen. Beim Abruf der Website fallen technische Verbindungsdaten beim Hostinganbieter an.

## Drittanbieterkomponenten

[Lizenzhinweise zu den ausgelieferten Komponenten](public/third-party-notices.txt)
