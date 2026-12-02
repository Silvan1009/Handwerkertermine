# Story 06: Offene Fragen klären

**Status:** Offen  
**Priorität:** Hoch (die Antworten bestimmen, was als Nächstes gebaut wird)

## User Story

**Als** Verantwortlicher für Handwerkertermine  
**möchte ich** die offenen Fragen zur App und zur Arbeitsweise an einer Stelle entscheiden,  
**damit** nichts auf Annahmen gebaut wird und keine Frage in einem Chatverlauf verloren geht.

## Akzeptanzkriterien

Erfüllt ist ein Punkt, wenn unter „Entscheidung“ eine Antwort steht und – falls sie etwas ändert – die Änderung umgesetzt oder als Story erfasst ist.

### Fragen zur App

- [ ] **1. Notfall am Abend: auch Zeiten am nächsten Morgen anbieten?**  
  Heute sieht der Handwerker in einem Wunschfenster nur die ersten 6 freien Uhrzeiten (`cardTimes` in `src/slots.ts`). Bei einem Notfall am Abend liegen die oft alle in der Nacht.  
  *Empfehlung:* Ja, auch Zeiten am Morgen anbieten.  
  **Entscheidung:** –
- [ ] **2. „Heute“ nachträglich: erst erlauben, wenn der Handwerker selbst etwas vorgeschlagen hat?**  
  Neue Anfragen für heute gehen nur als Notfall. Zu einer bestehenden Anfrage kann der Kunde über „Eigene Zeit“ trotzdem eine Zeit für heute vorschlagen; der Handwerker muss zustimmen (`proposeOptions` in `src/requests.ts`). So lässt sich die Notfallregel umgehen.  
  *Empfehlung:* Ja, vorher nicht erlauben.  
  **Entscheidung:** –
- [ ] **3. „Eigene Zeit“ in neuen Anfragen so lassen?**  
  Auswahlfelder: ab morgen bis 60 Tage im Voraus, auch am Wochenende, Beginn zur vollen Stunde zwischen 6 und 20 Uhr, Dauer 1, 2 oder 4 Stunden (`src/slots.ts`). „Samstag ganztags“ geht damit nicht.  
  *Empfehlung:* Vorerst so lassen.  
  **Entscheidung:** –

### Vor Story 01 zu klären

- [ ] **4. Telefonnummern im Klartext speichern?**  
  Nötig, um die Nummer der Gegenseite anzuzeigen. Bisher speichert die App nur einen Hash und die letzten zwei Ziffern; die Datenschutzseite müsste mitgeändert werden.  
  **Entscheidung:** –
- [ ] **5. Welcher SMS-Anbieter?**  
  Nötig für die Anmeldung per SMS-Code und für echte Bestätigungscodes. Bisher gibt es SMS nur im Test-Postfach der Entwicklung.  
  **Entscheidung:** –

### Reihenfolge

- [ ] **6. Mit den kleinen Punkten anfangen?**  
  Erfolgsmeldungen ([Story 02](./02-einfache-terminvorschlaege.md)), roher Pfad `(/profil)` ([Story 03](./03-weniger-komplexitaet.md)), Spam-Hinweis ([Story 01](./01-einstieg-login-kontakt.md)), Rückfragen vor Stornieren und Löschen ([Story 05](./05-alltagsdetails-und-robustheit.md)).  
  *Empfehlung:* Ja.  
  **Entscheidung:** –

### Regeln für die Arbeit mit Claude

Vorschläge aus den Rückschauen; keiner ist angewendet, jeder braucht ein ausdrückliches Ja.

- [ ] **A. `improve-loop`: Ein PASS gilt nur für den geprüften Stand.** Nach jeder weiteren Änderung an Code oder Tests wird neu geprüft, oder der Bericht nennt die Änderung als nicht unabhängig geprüft.  
  *Empfehlung:* Ja.  
  **Entscheidung:** –
- [ ] **B. `improve-loop`: Unterbrochene Prüfungen zählen nicht.** Den Prüfer fortsetzen oder neu starten und alle Prüfbefehle erneut ausführen lassen.  
  *Empfehlung:* Ja.  
  **Entscheidung:** –
- [ ] **C. `loop-evaluator`: Gezielt nach Lücken trotz grüner Tests suchen** (andere Eingabewege, Fehlermeldungen gegen Zusagen im Text, Verhalten nach Server-Fehlern, neue Probleme durch Korrekturen).  
  *Empfehlung:* Ja.  
  **Entscheidung:** –
- [ ] **E. Projekt-`CLAUDE.md`, Abschnitt „Prüfen“:** In E2E-Tests nach Link-Klicks `folgen` aus `e2e/helpers.ts` nutzen und Fehlerprüfungen nie lockern; Datenbankabfragen mit `EXPLAIN QUERY PLAN` bei realistischer Maximalgröße prüfen.  
  *Empfehlung:* Optional, steht bereits in den Lehren (`.claude/LESSONS.md` und globale Lehrendatei).  
  **Entscheidung:** –
- [ ] **F. Globale `CLAUDE.md`:** Vor der unabhängigen Prüfung alle Aufrufstellen abgleichen; fremde Patches nur Test für Test übernehmen.  
  *Empfehlung:* Nicht nötig, steht bereits in den Lehren.  
  **Entscheidung:** –
