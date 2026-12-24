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

## Erstbemusterung (Vorbereitung für Babtec)

QS-Check ergänzt das CAQ-System **Babtec**, ersetzt es aber nicht: Hier wird eine Bemusterung gemeinsam mit der Technik geplant und vorbereitet, die Nachweise werden erstellt und anschließend gesammelt in Babtec hochgeladen. Lieferdaten, Bewertung, Freigabe und Maßnahmen werden ausschließlich in Babtec geführt – so entsteht keine doppelte Datenpflege.

1. **Planung** – Teil, Zeichnung/Index, Werkstoff, Babtec-Vorgangsnummer, Anlass, Vorlagestufe, Prüflinge, Termine, Beteiligte (QS, Technik, Lieferant).
2. **Zeichnung & Merkmale** – PDF-Zeichnung stempeln, Maße automatisch erkennen, Toleranz, Prüfmittel und besondere Merkmale (BM/SC, CC) je Merkmal.
3. **Nachweise** – Checkliste je Vorlagestufe mit Verantwortlichem, Termin, Status, Hinweis und angehängten Dateien.
4. **Abstimmung** – Klärungspunkte mit der Technik (Frage, Ergebnis/Festlegung, Verantwortlich, Termin); Vorschläge aus unklaren Toleranzen, besonderen Merkmalen ohne Prüfmittel und n.i.O.-Ergebnissen.
5. **Messwerte** – Tabelle Merkmale × Prüflinge mit i.O./n.i.O., Mittelwert, Streuung und Cpk (ab 5 Werten); Enter-Navigation und Einfügen aus Excel.
6. **Übergabe Babtec** – Vorbereitungsstand, **Babtec-Paket (ZIP)** und Markierung „an Babtec übergeben“; danach kann der Vorgang lokal gelöscht werden.

**Babtec-Paket:** Prüfbericht (PDF, ohne Freigabeblock), gestempelte Zeichnung, Merkmalliste (Excel), Q-DAS (.dfq/.dfd), Bemusterungsplan (PDF), alle Nachweis-Dateien und `Inhalt.txt` mit dem Verwendungszweck jeder Datei. Dateinamen beginnen mit der Babtec-Vorgangsnummer. Welche Importe (Excel, Q-DAS) in Babtec eingerichtet sind, legt die Babtec-Administration fest; ohne Import werden die Dateien als Dokumente zum Vorgang abgelegt.

**Zusammenarbeit:** Da jede Person nur im eigenen Browser speichert, erstellt „Weitergeben“ eine Austauschdatei (`.qscheck.json`) mit Zeichnung und Nachweisen. Die Technik öffnet sie über „Datei öffnen“, ergänzt und schickt sie zurück; beim Öffnen wird der Stand verglichen und vor dem Ersetzen nachgefragt. Es gibt keine gleichzeitige Bearbeitung.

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
