# Story 05: Alltagsdetails & Robustheit

**Status:** Offen (teilweise begonnen)  
**Priorität:** Mittel

## User Story

**Als** wenig technikaffiner Nutzer am Smartphone  
**möchte ich** verständliche Gewerk-Auswahlen, vollständige Termininfos in Benachrichtigungen, Schutz vor Fehlklicks und eine zuverlässige Foto-Auswahl haben,  
**damit** ich sicher durch die App komme und nichts versehentlich lösche oder falsch suche.

## Ausgangslage

- Gewerke sind Freitext; die Suche schlägt nur vorhandene Gewerke vor (`src/app/suche/page.tsx`).
- Mails zu Anfrage, Vorschlag, Ablehnung und Zusage nennen die Gegenseite, bei Zeiten auch diese, und verlinken direkt auf die Anfrage. Storno-, Bewertungs-, Einspruchs- und Löschmails führen nur zur Startseite (`notifyOther` in `src/requests.ts`, `src/deletion.ts`).
- „Stornieren“, „Nur ablehnen“ und „Löschen“ im Kalender wirken sofort; „Konto löschen“ verlangt exakt `LÖSCHEN` (`src/deletion.ts`).
- Die Fotoauswahl verkleinert Bilder, übernimmt höchstens 5 mit Hinweis und schickt das Original, wenn das Verkleinern nicht geht. Eine Vorschau gibt es nicht (`src/app/image-picker.tsx`).

## Akzeptanzkriterien

- [ ] **Feste Gewerkliste:** Bei Registrierung, Profil und Suche gibt es eine verständliche Standardliste (z. B. *Sanitär & Heizung*, *Elektrik*, *Maler & Lackierer*, *Schreiner*, *Dachdecker*, *Schlüsseldienst*, *Sonstiges*).
- [ ] **Aussagekräftige Benachrichtigungen:** Alle Mails (und ggf. SMS) enthalten Name der Gegenseite, Datum und Uhrzeit des Termins bzw. Vorschlags sowie einen direkten Link zur Anfrage.  
  *Teilweise:* siehe Ausgangslage.
- [ ] **Schutz vor Fehlklicks:** „Stornieren“, „Nur ablehnen“ und „Löschen“ im Kalender erfordern eine kurze Bestätigung. „Konto löschen“ wird fehlertoleranter (z. B. Groß-/Kleinschreibung egal oder ein Wort ohne Umlaut).
- [ ] **Robuster Foto-Upload:** Vorschaubilder mit Entfernen-Knopf, Hinweis bei mehr als 5 Bildern und Verkleinerung über `<canvas>`, falls `OffscreenCanvas` fehlt.  
  *Teilweise:* Nur der Hinweis bei mehr als 5 Bildern.

## Betroffene Bereiche

- `src/availability.ts`, `src/requests.ts`, `src/deletion.ts`, `src/profile.ts`
- `src/app/anfrage-karte.tsx`, `src/app/kalender/page.tsx`, `src/app/profil/loeschen.tsx`, `src/app/image-picker.tsx`
