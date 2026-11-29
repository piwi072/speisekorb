# Speisekorb

**Speisekorb** ist eine installierbare Web-App (PWA) für entspannte Wochenplanung, Reste- & Fitness-Küche und gemeinsames Einkaufen — flexibel für Einzelpersonen, WGs und Familien (1 bis 12 Personen), dauerhaft für **0 €** hostbar und ohne App-Store-Hürden auf iOS, Android und Desktop nutzbar.

---

## Funktionen im Überblick

* **Gerichte-Übersicht & Haushalts-Voting:** 26 beliebte Alltagsklassiker (inkl. High-Protein-Gerichte) — filterbar nach *Gewünscht*, *Klassiker*, *Schnell*, *Protein*, *Günstig*, *Vegetarisch*, *Frühstück* und *Vorrat*. Alle Mitglieder können per 👍 für ihre Wunschgerichte der Woche abstimmen.
* **Eigene Rezepte, Kamera-Foto & Import:** Eigene Gerichte anlegen (inkl. komprimiertem Foto-Upload), bestehende anpassen oder Rezepte über **Text-Import** bzw. **Link-Import** einlesen und vor dem Speichern frei überarbeiten.
* **Entschlackter Wochenplan:**
  * Standardmäßig als stressfreie **„Diese Woche (flexibel)“**-Liste mit 1-Tap **„✓ Gekocht“**-Status — oder umschaltbar auf feste Wochentage (*Mo–So*, optional mit *Frühstück · Mittag · Abend*).
  * Skalierbar von **1 bis 12 Personen** (global oder pro Gericht mit eigenen Notizen) und optionales Kassenbon-Budget.
* **Küche & „Was koche ich jetzt?“:**
  * **Trockenvorrat-Schublade** (Reis, Nudeln, Mehl, Zucker, Backpulver, Gewürze, Öle) wird beim Kochen automatisch vorausgesetzt.
  * **Kühlschrank (Frisches + Foto):** Obst, Gemüse, Milchprodukte & Proteine abhaken oder kurz abfotografieren (mit optionaler kostenloser Gemini-Vision-Erkennung).
  * **Ziel-Matching & dynamischer Reste-Bauer:** Wähle z. B. *♻️ Reste verwerten*, *💪 Nach dem Sport / Protein*, *⚡ Schnell*, *€ Günstig* oder *🥦 Vegetarisch* → die App findet passende Gerichte (inkl. *„Fehlende Zutaten auf Liste“*) oder baut direkt ein eigenes Gericht aus deinen Kühlschrank-Zutaten.
* **Kachel-Einkaufsliste mit echter Packungs-Mathematik:**
  * Farbige Kacheln (Terrakotta = kaufen, Salbeigrün = im Wagen) mit Listen-Toggle, **Rückgängig-Leiste (Undo)**, **Laden-Tabs** (*Supermarkt*, *Drogerie / dm*, *Bäcker*) und Supermarkt-Gang-Sortierung (*REWE*, *EDEKA*, *ALDI*, *Lidl*, *dm*).
  * **Smarte Kombination & Packungsgrößen:** Führt Rezepte + Alltags-Basics zu einer Kachel zusammen, rundet realistisch auf Supermarkt-Packungen (z. B. `375 g Butter → 2 Pack. · ~125 g Rest für den Alltag`) und berücksichtigt vorhandene Kühlschrank-Vorräte.
  * **Wochen-Basics & isolierte Verbrauchs-Analyse:** Trennt Alltagsartikel (Frühstück, Abendbrot, Haushalt) von Einzelrezepten, erkennt den wöchentlichen Durchschnitt (z. B. *Ø 1,5× / Woche*) und bietet ein direktes Schnell-Kachelbrett unter der Liste.
* **Konfliktfreier Echtzeit-Sync (0 €):** Arbeitet offline-first lokal und synchronisiert optional per kostenlosem Supabase Free Tier mit Item-Level-Merge und einfachem Einladungslink über beliebig viele Smartphones.

---

## Lokale Entwicklung

```bash
npm install
npm run dev
```

Prüfung & Produktions-Build:

```bash
npm run lint
npm run build
```

---

## Kostenloses Hosting & Echtzeit-Sync einrichten (0 €)

### 1. GitHub Pages (PWA)
1. Im Repository unter **Settings → Pages** als Source **GitHub Actions** wählen.
2. Der Workflow in [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) veröffentlicht die App bei jedem Push auf `main` automatisch.
3. Auf dem Smartphone öffnen und über **„Zum Home-Bildschirm“** (iOS Safari) bzw. **„App installieren“** (Android Chrome) ablegen.

### 2. Optional: Konfliktfreier Echtzeit-Sync (Supabase Free Tier)
1. Kostenloses Projekt auf [supabase.com](https://supabase.com) erstellen.
2. Im **SQL Editor** das Skript [`supabase/schema.sql`](supabase/schema.sql) einmalig ausführen.
3. `VITE_SUPABASE_URL` und `VITE_SUPABASE_ANON_KEY` entweder als GitHub-Actions-Secrets hinterlegen oder direkt in der App unter *Haushalt → Einrichtung & Admin* eintragen und anschließend den **Einladungslink** teilen.

---

## Tech-Stack

* **Frontend:** React 19, TypeScript, Vite, Vanilla CSS
* **Icons:** `lucide-react`
* **Offline & Installation:** PWA Web App Manifest + Service Worker
* **Optionaler Realtime-Sync:** `@supabase/supabase-js` (PostgreSQL + Realtime + Item-Merge)
