# Speisekorb

**Speisekorb** ist eine installierbare Web-App (PWA) für entspannte Wochenplanung, Vorrats- & Fitness-Küche und gemeinsames Einkaufen — flexibel für Einzelpersonen, WGs und Familien (1 bis 12 Personen), dauerhaft für **0 €** hostbar und ohne App-Store-Hürden auf iOS, Android und Desktop nutzbar.

---

## Funktionen im Überblick

* **Gerichte-Übersicht, Favoriten & Haushalts-Voting:** 55 Alltagsklassiker (inkl. High-Protein- und schnelle Feierabend-Gerichte) — filterbar nach *❤️ Favoriten*, *👍 Gewünscht*, *Klassiker*, *Schnell*, *Protein*, *Günstig*, *Vegetarisch*, *Frühstück* und *Vorrat*.
* **Eigene Rezepte, Foto-Upload & Import (Instagram, Link, Text, Foto & Web Share Target):** Eigene Gerichte anlegen (inkl. WebP-komprimiertem Foto), bestehende anpassen oder Rezepte aus Instagram, Chefkoch, Food-Blogs und Apps über **Link-Import**, **Text-Import**, **KI-Foto-Import** oder direkt per **„Teilen → Speisekorb“** übernehmen und vor dem Speichern frei bearbeiten.
* **Flexibler Wochenplan, echter KW-Kalender & Vorlagen:**
  * Stressfreie **„Diese Woche (flexibel)“**-Liste mit 1-Tap **„✓ Gekocht“**-Status oder echter **Kalender nach Kalenderwochen (`KW`)** (*Mo–So*, optional mit *Frühstück · Mittag · Abend*), inklusive **1-Tipp-Verschieben** auf einen anderen Tag oder in die nächste Woche.
  * **3-Sekunden-Kurz-Check beim Einplanen:** Direkt antippen, was für dieses Gericht schon im Haus ist; im Kalender lässt sich die nächste Woche bei Bedarf mit einem Tipp in die Einkaufsliste einbeziehen.
  * **Smarte Wochenvorlagen & Koch-Studio:** Beliebte Wochenpläne speichern/laden und Gerichte im ablenkungsfreien Koch-Studio mit automatischen Schritt-Timern kochen.
* **Küche & „Was koche ich jetzt?“:**
  * **Lernendes Gewürz- & Dauer-Basis-Regal:** Nur echte Dauer-Basics (Gewürze, Öle, Zucker, Backpulver) werden automatisch gelernt und nie doppelt auf die Liste gesetzt; Vorratsartikel lassen sich mit **1 Tipp („Leer → auf Liste“)** direkt nachbestellen.
  * **Frisches, KI-Foto-Scanner & „Zuletzt gekauft“-Verzahnung:** Obst, Gemüse, Milchprodukte & Proteine abhaken oder per **KI-Foto-Scanner** (Kamera & Galerie, Multi-Foto, Review-Chips mit automatischer Vorrat-/Gewürz-Trennung) erkennen lassen. Frisch abgehakte Artikel („Im Wagen“), abgeschlossene Einkäufe und gescannte Kassenbons fließen automatisch mit Frische-Boost in passende Rezeptvorschläge ein.
  * **Ziel-Matching & dynamischer Reste-Bauer:** Nach *♻️ Reste verwerten*, *💪 Nach dem Sport / Protein*, *⚡ Schnell*, *€ Günstig* oder *🥦 Vegetarisch* filtern.
* **Visuelle Kachel-Einkaufsliste (Bring!-Stil) mit Ein-Daumen-Laden-Modus & Packungs-Mathematik:**
  * **Echter Laden-Modus („Im Laden“):** Große 2-Spalten-Abhak-Zonen, **Lang-Drücken** für Details, Prioritäts-Labels (*🔥 Dringend*, *🏷️ Angebot*, *👌 Wenn’s passt*), **Produktfotos direkt am Artikel**, Gang-Springen, Fortschrittsbalken, aktives Display (*Wake Lock*), Haptik-Feedback, Ein-Daumen-Aktionsleiste (inkl. Kundenkarten-Direktzugriff) und klare Offline-/Sync-Rückmeldung.
  * **Mehrere eigene Listen, Katalog-Browser, Spracheingabe & „Passt dazu“-Vorschläge:** Neben dem Wocheneinkauf eigene Listen anlegen (z. B. *Baumarkt*, *Urlaub*, *Party*), im visuellen Kategorie-Katalog stöbern, Artikel per Mikrofon einsprechen (oder via Siri-Kurzbefehl `?add=Milch`), 1-Tap-**Familien-Pings** (inkl. Web-Push auf iOS & Android) senden und **digitale Kundenkarten** (REWE Bonus, PAYBACK, Lidl Plus, dm…) mit offline **EAN-13-, EAN-8- und Code-128-Barcodes** sowie QR-/Foto-Zuschnitt an der Kasse vorzeigen.
  * 29 eigene Vektor-Illustrationen (u. a. Frischkäse, Butter, Milch, Eier, Käse, Kaffee, Nudeln, Reis, Toilettenpapier, Küchenrolle, Zahnpasta, Waschmittel, Deo/Sprühdeo), Listen-Toggle, **Rückgängig-Funktion**, **„Zuletzt gekauft“-Schnellleiste**, **Laden-Filter** (*Supermarkt*, *Drogerie / dm*, *Bäcker*) sowie Ketten- und **eigene Abteilungs-Sortierung**.
  * **Smarte Kombination & Packungsgrößen:** Führt Rezepte + Alltags-Basics zusammen und rechnet auf reale Packungsgrößen um (z. B. `375 g Butter → 2 Pack. · ~125 g Rest`).
  * **Kassenbon-Scanner, editierbare Wochen-Basics, Sammlungen, Teilen & isolierte Alltags-Analyse:** Trennt Alltagsartikel sauber von Einzelrezepten und berechnet den wöchentlichen Durchschnitt (z. B. *Ø 1,5× / Woche*).
* **Abgesicherter Echtzeit-Sync & Backup (0 €):** Offline-first lokal mit automatischer Wiederverbindung nach Funklöchern im Supermarkt (inkl. 1-Klick JSON-Backup & Wiederherstellung) sowie optionaler Echtzeit-Sync über Supabase Free Tier mit gehärteten RPC-Funktionen, privatem Broadcast-Kanal, Live-Partner-Meldungen und konfliktfreiem Item-Merge.

---

## Lokale Entwicklung & Tests

```bash
npm install
npm run dev
```

Vollständige Prüfung (Secret-/Release-Check, Lint, Tests, Produktions-Build & Dist-Check):

```bash
npm run check
```

Einzeln ausführbar: `npm run check:security`, `npm run lint`, `npm test`, `npm run build`.

---

## Kostenloses Hosting & Echtzeit-Sync einrichten (0 €)

### 1. GitHub Pages (PWA)
1. Im Repository unter **Settings → Pages** als Source **GitHub Actions** wählen.
2. Der Workflow in [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) prüft (`check:security` + `lint` + `test` + `build` + `check:dist`) bei Pull Requests und veröffentlicht die App bei jedem Push auf `main` automatisch.
3. Auf dem Smartphone öffnen und über **„Zum Home-Bildschirm“** (iOS Safari) bzw. **„App installieren“** (Android Chrome) ablegen.

### 2. Optional: Abgesicherter Echtzeit-Sync (Supabase Free Tier)
1. Kostenloses Projekt auf [supabase.com](https://supabase.com) erstellen.
2. Im **SQL Editor** das gehärtete Skript [`supabase/schema.sql`](supabase/schema.sql) ausführen (sperrt direkten Tabellen-Scan und aktiviert geschützte Code-RPCs).
3. `VITE_SUPABASE_URL` und `VITE_SUPABASE_ANON_KEY` als GitHub-Actions-Secrets hinterlegen oder in der App unter *Haushalt → Einrichtung & Admin* eintragen und den **Einladungslink** teilen.

---

## Tech-Stack

* **Frontend:** React 19, TypeScript, Vite, Vanilla CSS
* **Icons & Illustrationen:** `lucide-react` + eigene Produkt-SVGs
* **Tests & Qualität:** `vitest`, `oxlint`
* **Offline & Installation:** PWA Web App Manifest (inkl. Web Share Target) + Service Worker mit Update-Erkennung
* **Optionaler Realtime-Sync:** `@supabase/supabase-js` (SECURITY DEFINER RPCs + Realtime Broadcast + CRDT Item-Merge)
