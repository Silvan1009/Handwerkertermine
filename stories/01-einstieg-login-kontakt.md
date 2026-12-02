# Story 01: Einstieg, Login & direkter Kontakt

**Status:** Offen  
**Priorität:** Hoch

## User Story

**Als** Kunde ohne große App-Erfahrung (oder Handwerker unterwegs auf der Baustelle)  
**möchte ich** Handwerker sofort ohne vorherige Registrierung suchen, mich unkompliziert per SMS-Code anmelden und bei Terminen Einsatzadresse sowie Telefonnummer sehen,  
**damit** ich im Alltag oder Notfall schnell Hilfe bekomme und bei Rückfragen einfach anrufen kann.

## Ausgangslage

- Ohne Anmeldung zeigt die Startseite nur ein Feld „Anmelden oder registrieren“ (`src/app/ui.tsx`), ohne Erklärung der App. Die Suche (`src/app/suche/`) leitet Unangemeldete weg.
- Angemeldet wird nur per E-Mail-Link (`src/accounts.ts`), mit Bestätigung per Knopf (`src/app/login/`). Handynummern dienen nur der Bestätigung für dringende Anfragen (`src/phone.ts`).
- Es gibt weder eine Einsatzadresse noch eine sichtbare Telefonnummer; gespeichert wird bewusst nur ein Hash der Nummer (`src/db/schema.ts`, Datenschutzseite). Weniger als 24 h vor dem Termin gibt es keinen Kontaktweg.
- Aus Terminmails kann man ohne Anmeldung antworten (`src/app/antwort/`).

## Akzeptanzkriterien

- [ ] **Öffentliche Suche:** Unangemeldete Besucher sehen eine kurze Erklärung der App und können direkt nach Gewerk, PLZ/Ort und Notfall-Annahme suchen.
- [ ] **Späte Anmeldung / Gast-Einstieg:** Erst beim Absenden einer Anfrage werden Name sowie Telefonnummer oder E-Mail abgefragt; der eingegebene Text geht beim Login nicht verloren.
- [ ] **SMS-Anmeldung als Alternative:** Kunden und Handwerker können sich wahlweise per 6-stelligem SMS-Code oder per E-Mail-Link anmelden. *(Setzt einen SMS-Anbieter voraus; bisher gibt es SMS nur im Test-Postfach.)*
- [ ] **Verständliche Rückmeldungen:** Nach dem Anfordern eines Links oder Codes erscheint eine klare, beruhigende Anleitung (inkl. Hinweis auf Spam-Ordner bzw. SMS-Eingang).  
  *Teilweise:* „Der Link ist unterwegs – schau in dein Postfach.“ Der Hinweis auf den Spam-Ordner fehlt.
- [ ] **Adresse & Telefonnummer:**
  - Bei einer Anfrage kann (spätestens zur Bestätigung) die Einsatzadresse (Straße, Hausnummer, optional Stockwerk/Klingel) angegeben werden.
  - Nach Terminbestätigung (oder auf Wunsch ab Anfrage) sehen beide Seiten eine klickbare Telefonnummer (`tel:`) der Gegenseite. *(Braucht eine Entscheidung zum Datenschutz: Die Nummer müsste im Klartext gespeichert werden.)*
  - Wenn eine Online-Stornierung (< 24 h) nicht mehr möglich ist, wird direkt die Telefonnummer des Handwerkers zum Anrufen angezeigt.

## Betroffene Bereiche

- `src/db/schema.ts`
- `src/accounts.ts`, `src/phone.ts`, `src/requests.ts`, `src/profile.ts`
- `src/app/page.tsx`, `src/app/ui.tsx`, `src/app/suche/page.tsx`, `src/app/anfrage-karte.tsx`, `src/app/datenschutz/page.tsx`
