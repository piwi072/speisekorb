# Speisekorb

**Speisekorb** ist eine installierbare Web-App (PWA) für entspannte Wochenplanung und gemeinsames Einkaufen — flexibel für Einzelpersonen, WGs und Familien (1 bis 12 Personen), komplett kostenlos hostbar und ohne App-Store-Hürden direkt auf iOS, Android und Desktop nutzbar.

---

## Highlights & Funktionen

* **Visuelle Gerichte-Übersicht:** 24 beliebte Alltagsklassiker direkt integriert — filterbar nach *Klassiker*, *Schnell*, *Basic (€)*, *Vegetarisch*, *Frühstück* und *Reste-Retter* (zeigt Gerichte passend zum vorhandenen Küchenvorrat).
* **Eigene Rezepte & Internet-Import:** Eigene Gerichte anlegen, bestehende anpassen oder Rezepte per **URL-Import** (Schema.org/JSON-LD) bzw. **Text-Import** einlesen und vor dem Speichern frei überarbeiten.
* **Flexibler Wochenplan:**
  * Skalierbar von **1 bis 12 Personen** — global oder individuell pro Gericht inkl. eigener Notizen.
  * Wählbarer Zeitraum (3, 5 oder 7 Tage) und Modus (**1 Hauptmahlzeit/Tag** oder **Frühstück · Mittag · Abend**).
  * Optionaler **Budget-Sektor** mit Stufen (*Basic*, *Normal*, *Genuss*) und Live-Kostenschätzung.
  * **„Was ist schon in der Küche?“**-Abgleich zieht vorhandene Zutaten automatisch von der Einkaufsliste ab.
* **Kachel-Einkaufsliste (mit Listen-Toggle):**
  * Großflächige, daumenfreundliche Kacheln (Rot = kaufen, Grün = im Wagen) gruppiert nach Supermarkt-Abteilungen (u. a. REWE, EDEKA, ALDI, Lidl, dm).
  * **Automatische Mengen-Zusammenführung (Smart Merge):** Gleiche Zutaten mehrerer Gerichte werden summiert und zeigen an, für welche Gerichte sie benötigt werden.
  * Schnell-Eingabe mit 130+ Lebensmittel- & **Haushalts-/Utensilien**-Vorschlägen.
  * **„Ich gehe jetzt einkaufen“-Status** & Nachrichten-Share für den gesamten Haushalt.
* **Kühlschrank-Basics & 1-Tap-Pakete:** Fertige und individuell erweiterbare Pakete (z. B. *Kühlschrank-Basic*, *Frühstücks-Paket*, *Haushalt & Utensilien*) mit einem Tipp auf die Liste setzen.
* **Smarter Verbrauchs-Tracker:** Lernt aus abgeschlossenen Einkäufen den durchschnittlichen Haushaltsverbrauch (z. B. *Ø 1,5× pro Woche*) und schlägt Artikel rechtzeitig wieder vor.
* **Einkaufs-Reminder:** Wiederkehrende Erinnerungen per Browser-Notification sowie als `.ics`-Kalenderexport für zuverlässige System-Alerts auf Smartphone & Smartwatch.
* **Echtzeit-Haushalts-Sync (0 €):** Läuft sofort lokal im Browser und synchronisiert optional in Echtzeit über alle Geräte per kostenlosem Supabase Free Tier und einfachem Einladungslink.

---

## Lokale Entwicklung

```bash
npm install
npm run dev
```

Produktions-Build prüfen:

```bash
npm run build
```

---

## Kostenloses Hosting & Echtzeit-Sync einrichten (0 €)

### 1. Kostenlos als PWA über GitHub Pages veröffentlichen
1. In den Repository-Einstellungen unter **Settings → Pages** als Source **GitHub Actions** wählen.
2. Der Workflow in [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) baut und veröffentlicht die PWA bei jedem Push auf `main` automatisch.
3. Auf dem Smartphone die URL öffnen und über **„Zum Home-Bildschirm“** (iOS Safari) bzw. **„App installieren“** (Android Chrome) wie eine native App ablegen.

### 2. Optional: Echtzeit-Sync zwischen mehreren Smartphones (Supabase Free Tier)
1. Kostenloses Projekt auf [supabase.com](https://supabase.com) anlegen.
2. Im **SQL Editor** den Inhalt von [`supabase/schema.sql`](supabase/schema.sql) einmalig ausführen.
3. Entweder:
   * **Direkt in der App:** Unter *Haushalt → Kostenlosen Supabase-Sync einrichten* die `Project URL` und den `anon public key` eintragen und anschließend den **Einladungslink** mit den anderen Haushaltsmitgliedern teilen.
   * **Oder fest im Build (empfohlen):** Im GitHub-Repository unter **Settings → Secrets and variables → Actions** die Secrets `VITE_SUPABASE_URL` und `VITE_SUPABASE_ANON_KEY` hinterlegen — dann sind alle Geräte direkt ohne manuelle Einrichtung verbunden und brauchen nur denselben Haushalts-Code.

---

## Tech-Stack

* **Frontend:** React 19, TypeScript, Vite, Vanilla CSS (ohne Framework-Overhead)
* **Icons:** `lucide-react`
* **Offline & Installation:** PWA Web App Manifest + Service Worker
* **Optionaler Realtime-Sync:** `@supabase/supabase-js` (PostgreSQL + Realtime)
