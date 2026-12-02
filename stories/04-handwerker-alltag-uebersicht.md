# Story 04: Handwerker-Alltag & Übersicht

**Status:** Teilweise erledigt  
**Priorität:** Mittel

## User Story

**Als** Handwerker (und als Kunde mit mehreren Anfragen)  
**möchte ich** sofort nach der Anmeldung sichtbar sein, offene Aufgaben getrennt von erledigten sehen und Termine ohne doppelte Kalenderpflege im Blick behalten,  
**damit** mich die App im Arbeitsalltag entlastet statt zusätzlichen Büroaufwand zu erzeugen.

## Ausgangslage

- Neue Handwerker sind sofort auffindbar, die Verfügbarkeit ergibt sich aus dem Kalender. Beim Anlegen werden Name, Gewerk und optional die PLZ gefragt, kein Ort (`src/app/willkommen/page.tsx`).
- Die Anfragenliste zeigt zuerst „du bist dran“, dann offene, dann den Rest; Stornierte und Vergangene sind eingeklappt. Bestätigte kommende Termine stehen nicht eigens hervorgehoben (`listRequests` in `src/requests.ts`).
- Handwerker werden als Karten mit „Anfragen“-Knopf gesucht (`src/app/suche/page.tsx`).
- Blocker gehen mit einem Tipp oder über mehrere Tage; es gibt keinen Kalender-Export (`src/app/kalender/page.tsx`).

## Akzeptanzkriterien

- [ ] **Kurzes Handwerker-Onboarding:** Direkt nach der ersten Anmeldung wird der Handwerker in einem kurzen Schritt nach PLZ/Ort, Telefonnummer und Notfall-Annahme gefragt.  
  *Teilweise:* Nur die PLZ (optional). Eine Handwerker-Telefonnummer gibt es nicht (siehe Story 01).
- [x] **Aufgeräumte Kunden-Suche:** Übersichtliche Karten mit direktem „Anfragen“-Knopf, der erst danach das Formular öffnet.
- [ ] **Gruppierte Anfragenliste:** Klar getrennt in 1. **Jetzt dran**, 2. **Bestätigte kommende Termine**, 3. **Wartet auf Antwort**, 4. **Erledigt / Storniert** (eingeklappt).  
  *Teilweise:* 1 und 4 sind gelöst; es gibt keine Gruppenüberschriften, und kommende Termine stehen hinter den offenen Anfragen.
- [x] **Praxistaugliche Blocker:** Blocker über einen Zeitraum (z. B. Betriebsferien).  
  *Anders gelöst:* Ein Tipp für Vormittag, Nachmittag oder ganzen Tag; das ausführliche Formular ist eingeklappt, leere Uhrzeiten bedeuten ganze Tage.
- [ ] **Kalender-Export (`.ics`):** Bestätigte Termine bieten „In Kalender speichern“ für Handwerker und Kunden.

## Betroffene Bereiche

- `src/requests.ts`, `src/app/page.tsx`, `src/app/anfrage-karte.tsx`, `src/app/willkommen/page.tsx`
