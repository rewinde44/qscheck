# QS-Check auf GitHub und Cloudflare Pages veröffentlichen

## 1. Quellcode auf GitHub hochladen

1. `qs-check-github.zip` entpacken. Im entpackten Ordner liegen `package.json`, `README.md`, `.github`, `public`, `scripts` und `tests`. In Windows lassen sich Punktdateien im Explorer unter **Ansicht → Anzeigen → Ausgeblendete Elemente** einblenden.
2. Bei GitHub ein [neues Repository](https://github.com/new) namens `qs-check` erstellen. Für den ersten Upload README, `.gitignore` und Lizenzvorlage im Formular abwählen. Die Repository-Sichtbarkeit bestimmt, wer den Quellcode auf GitHub sehen kann. Cloudflare Pages unterstützt öffentliche und private Repositories.
3. Im Repository **uploading an existing file** oder **Add file → Upload files** öffnen. Den gesamten Inhalt des entpackten Ordners in das Uploadfeld ziehen. `package.json` muss direkt in der Repository-Wurzel liegen. Die ZIP-Datei selbst wird nicht hochgeladen.
4. Mit **Commit changes** speichern. Unter **Actions → Tests und Build** lassen sich die automatischen Prüfungen für diesen Commit einsehen.

[GitHub-Anleitung zum Hochladen](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository?platform=windows)

## 2. Cloudflare Pages mit GitHub verbinden

Im [Cloudflare-Dashboard](https://dash.cloudflare.com/) unter **Workers & Pages** ein **Pages**-Projekt über **Connect to Git** bzw. **Import an existing Git repository** erstellen. GitHub verbinden, `qs-check` auswählen und **Begin setup** öffnen.

| Einstellung | Wert |
| --- | --- |
| Project name | `qscheck` (ergibt `qscheck.pages.dev`) |
| Production branch | `main` bzw. der Standardbranch des Repositories |
| Framework preset | `None` |
| Build command | `pnpm build` |
| Build output directory | `dist` |
| Root directory | leer lassen, damit Cloudflare in der Repository-Wurzel baut |
| Environment variables | `PNPM_VERSION` = `11.25.0` und `NODE_VERSION` = `24` |

`.node-version` legt Node.js 24 fest, `.github/workflows/ci.yml` führt Tests und Build bei jedem Push aus. Cloudflare installiert die Abhängigkeiten aus `pnpm-lock.yaml` und veröffentlicht die Dateien aus `dist/`. Die Pages-Maske braucht keinen separaten Deploy-Befehl. Mit **Save and Deploy** starten. Unter **Settings → Builds → Branch control** bei den Vorschau-Branches „All non-Production branches“ wählen, damit jeder andere Branch eine eigene Vorschauadresse erhält. Die Adresse des erfolgreichen Deployments steht im Projekt und endet standardmäßig auf `.pages.dev`. Änderungen am Produktionsbranch lösen weitere Deployments aus.

[Cloudflare Pages Git-Integration](https://developers.cloudflare.com/pages/get-started/git-integration/) · [Build-Umgebung](https://developers.cloudflare.com/pages/configuration/build-image/)

## 3. Zugriff und Funktion prüfen

- Die HTTPS-Adresse in einem zweiten Browser öffnen. Die drei Module müssen erreichbar sein. Mit `25` mm und `±0,2` mm liefert der Toleranzrechner `24,8` bis `25,2` mm.
- Mit Testdateien eine Zeichnung stempeln, eine Seite im PDF-Extractor öffnen und ein Word- oder Excel-Ergebnis herunterladen. Das lokale Browserprofil und die neue Website haben getrennte Speicherbereiche.
- Wenn nur das Team Zugriff haben soll, die Website in Cloudflare Access für den vorgesehenen Personenkreis freigeben. Produktionsadresse und Vorschauadressen prüfen. Die Sichtbarkeit des GitHub-Repositories steuert den Zugriff auf den Quellcode. Der Website-Zugriff wird separat eingerichtet. [Cloudflare Pages mit Access schützen](https://developers.cloudflare.com/pages/platform/known-issues/#enable-access-on-your-pagesdev-domain)
- Betreiber- und Datenschutzangaben auf den tatsächlichen Betrieb abstimmen. Die integrierte Seite beschreibt die Datenverarbeitung der Anwendung.

## Umfang des Pakets

Die veröffentlichte Fassung berechnet eigene Toleranzangaben. In der Erstbemusterung werden Abmaße aus der Zeichnung eingetragen, zum Beispiel `30±0,7`. Die fest eingebauten ISO- und DIN-Tabellen des lokalen Arbeitsstands gehören erst nach Freigabe zur Weitergabe in eine Veröffentlichung. Das betrifft auch die JavaScript-Dateien, die Cloudflare an Browser ausliefert. [DIN zur Übernahme von Tabellen](https://www.din.de/de/service-fuer-anwender/vervielfaeltigungsantrag/faq) · [ISO zur Nutzung von Normeninhalten](https://www.iso.org/copyright.html)

Für die Anwendung ist keine eigene Open-Source-Lizenz festgelegt. Hinweise zu den eingebundenen Bibliotheken und ihren Lizenzen stehen in `public/third-party-notices.txt`.
