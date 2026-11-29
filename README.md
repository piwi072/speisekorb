# Speisekorb

**Speisekorb** ist eine installierbare Web-App (PWA) für entspannte Wochenplanung, Vorrats- & Fitness-Küche und gemeinsames Einkaufen — flexibel für Einzelpersonen, WGs und Familien (1 bis 12 Personen), dauerhaft für **0 €** hostbar und ohne App-Store-Hürden auf iOS, Android und Desktop nutzbar.

---

## Funktionen im Überblick

* **Gerichte-Übersicht, Favoriten & Haushalts-Voting:** 26 Alltagsklassiker (inkl. High-Protein-Gerichte) — filterbar nach *❤️ Favoriten*, *👍 Gewünscht*, *Klassiker*, *Schnell*, *Protein*, *Günstig*, *Vegetarisch*, *Frühstück* und *Vorrat*.
* **Eigene Rezepte, Foto-Upload & Import (Link, Text & Web Share Target):** Eigene Gerichte anlegen (inkl. WebP-komprimiertem Foto), bestehende anpassen oder Rezepte aus Chefkoch, Food-Blogs und Apps über **Link-Import**, **Text-Import** oder direkt per **„Teilen → Speisekorb“** übernehmen und vor dem Speichern frei bearbeiten.
* **Flexibler Wochenplan, 2-Tage-Vorkochen & Vorlagen:**
  * Stressfreie **„Diese Woche (flexibel)“**-Liste mit 1-Tap **„✓ Gekocht“**-Status oder klassische Tagesansicht (*Mo–So*, optional mit *Frühstück · Mittag · Abend*).
  * **3-Sekunden-Kurz-Check beim Einplanen:** Direkt antippen, was für dieses Gericht schon im Haus ist — inkl. 1-Tap **„Für 2 Tage kochen (Reste am Folgetag)“** ohne doppelten Einkauf.
  * **Wochenvorlagen & Kalenderexport (`.ics`):** Beliebte Wochenpläne speichern/laden und bei Bedarf in den Smartphone-Kalender exportieren.
* **Küche & „Was koche ich jetzt?“:**
  * **Lernendes Gewürz- & Dauer-Basis-Regal:** Nur echte Dauer-Basics (Gewürze, Öle, Zucker, Backpulver) werden automatisch gelernt und nie doppelt auf die Liste gesetzt; Verbrauchswaren wie Nudeln oder Reis landen regulär auf der Einkaufsliste.
  * **Frisches & Foto-Check:** Obst, Gemüse, Milchprodukte & Proteine abhaken oder abfotografieren (optional mit kostenloser Gemini-Vision-Erkennung).
  * **Ziel-Matching & dynamischer Reste-Bauer:** Nach *♻️ Reste verwerten*, *💪 Nach dem Sport / Protein*, *⚡ Schnell*, *€ Günstig* oder *🥦 Vegetarisch* filtern.
* **Visuelle Kachel-Einkaufsliste (Bring!-Stil) mit Packungs-Mathematik:**
  * Eigene Vektor-Illustrationen (u. a. Frischkäse-Becher, Butter, Milchkarton, Quark/Skyr), Listen-Toggle, **Rückgängig-Funktion**, **„Zuletzt gekauft“-Schnellleiste**, **Laden-Filter** (*Supermarkt*, *Drogerie / dm*, *Bäcker*) sowie Ketten- und **eigene Abteilungs-Sortierung**.
  * **Smarte Kombination & Packungsgrößen:** Führt Rezepte + Alltags-Basics zusammen und rechnet auf reale Packungsgrößen um (z. B. `375 g Butter → 2 Pack. · ~125 g Rest`).
  * **Editierbare Wochen-Basics, Sammlungen, Teilen & isolierte Alltags-Analyse:** Trennt Alltagsartikel sauber von Einzelrezepten und berechnet den wöchentlichen Durchschnitt (z. B. *Ø 1,5× / Woche*).
* **Abgesicherter Echtzeit-Sync & Backup (0 €):** Offline-first lokal (inkl. 1-Klick JSON-Backup & Wiederherstellung) sowie optionaler Echtzeit-Sync über Supabase Free Tier mit gehärteten RPC-Funktionen, privatem Broadcast-Kanal und konfliktfreiem Item-Merge.

---

## Lokale Entwicklung & Tests

```bash
npm install
npm run dev
```

Prüfung, automatisierte Tests & Produktions-Build:

```bash
npm run lint
npm test
npm run build
```

---

## Kostenloses Hosting & Echtzeit-Sync einrichten (0 €)

### 1. GitHub Pages (PWA)
1. Im Repository unter **Settings → Pages** als Source **GitHub Actions** wählen.
2. Der Workflow in [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) prüft (`lint` + `test`) und veröffentlicht die App bei jedem Push auf `main` automatisch.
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
