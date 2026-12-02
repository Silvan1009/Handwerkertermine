# Story 02: Einfache Terminvorschläge

**Status:** Weitgehend erledigt  
**Priorität:** Niedrig (nur noch Reste)

## User Story

**Als** Handwerker (oder Kunde bei einem Gegenvorschlag)  
**möchte ich** Termine mit wenigen Tipps anhand meiner freien Zeiten vorschlagen und bei Eingabefehlern meine Daten nicht verlieren,  
**damit** ich am Smartphone nicht umständlich zwei Datumsfelder ausfüllen oder Termine blind ins Blaue raten muss.

## Ausgangslage

- Kunden tippen Halbtage an, Handwerker sagen mit einem Tipp eine freie Uhrzeit fest zu oder kreuzen eigene freie Zeiten an (`src/app/zeitwahl.tsx`, `src/slots.ts`).
- Nur „Eigene Zeit“ auf einer bestehenden Karte verlangt noch zwei `datetime-local`-Felder (`src/app/anfrage-karte.tsx`).
- Nach einem Fehler bleiben nur Text und Zeiten einer **neuen** Anfrage erhalten (`src/app/entwurf.ts`).
- „Anfrage senden“ meldet Erfolg; Zusagen, Vorschlagen, Annehmen und Stornieren zeigen nur den geänderten Stand der Karte (`src/app/actions.ts`, `src/app/run.ts`).

## Akzeptanzkriterien

- [x] **Einfache Zeitwahl:** Ein Terminvorschlag braucht normalerweise kein eingetipptes Datum.  
  *Anders gelöst:* Statt eines Datums mit Schnellwahl werden freie Zeiten angetippt, mit Dauer 1, 2 oder 4 Stunden. „Heute“ geht bei neuen Anfragen nur als Notfall.
- [x] **Kalender-Kontext beim Vorschlagen:** Der Handwerker errät keine freien Zeiten.  
  *Anders gelöst:* Angeboten werden nur freie Uhrzeiten. Bei „Eigene Zeit“ wird die Belegung des Tages nicht angezeigt.
- [x] **Hilfe beim Gegenvorschlag:** Der Kunde sieht je Halbtag „frei“ oder „belegt“, ohne private Kalenderdetails.
- [ ] **Kein Datenverlust bei Fehlern:** Scheitert ein Formular (z. B. fehlendes Feld, Zeitkonflikt), bleiben alle bisherigen Eingaben erhalten und der Fehler steht direkt am Formular.  
  *Teilweise:* Nur bei neuen Anfragen und ohne Fotos. „Eigene Zeit“, Kalender, Profil und Inserat verlieren Eingaben; der Fehler steht oben auf der Seite.
- [ ] **Klares Erfolgsfeedback:** Jede Hauptaktion (Anfrage senden, Vorschlag senden, Termin zusagen oder annehmen, Stornieren) zeigt eine eindeutige, grüne Bestätigungsmeldung.  
  *Teilweise:* Nur beim Anfragen.

## Betroffene Bereiche

- `src/app/actions.ts`, `src/app/run.ts`, `src/app/anfrage-karte.tsx`, `src/app/zeitwahl.tsx`, `src/app/entwurf.ts`
