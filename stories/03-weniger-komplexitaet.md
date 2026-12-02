# Story 03: Weniger Komplexität & Bürokratie

**Status:** Teilweise erledigt  
**Priorität:** Mittel

## User Story

**Als** Kunde oder Handwerker  
**möchte ich** nicht von Punkteständen, Einspruchsfristen, Profil-Umwegen oder Vorzeichen-Regeln verwirrt werden,  
**damit** ich die App ohne Erklärungsbedarf verstehe und sie im Notfall sofort nutzen kann.

## Ausgangslage

- Statt Punkten steht eine Bilanz in einem Satz im Profil; der Punktestand ist nur aufgeklappt sichtbar (`src/app/ui.tsx`).
- Die Handynummer lässt sich direkt auf der Anfrageseite bestätigen, über dem Formular (`src/app/anfrage/page.tsx`).
- Die Fehlermeldung ohne Nummer enthält noch den rohen Pfad `(/profil)` (`PHONE_REQUIRED` in `src/phone.ts`).
- Im Inserat gilt weiter „positiv = Aufschlag, negativ = Rabatt“ (`src/app/inserat/page.tsx`); Kunden sehen die Konditionen erst nach dem Absenden auf der Karte.

## Akzeptanzkriterien

- [x] **Score im Hintergrund:** Auf der Startseite steht kein Punktestand; ein Hinweis erscheint nur bei einer Sperre. *(Eine Vorwarnung, bevor eine Sperre droht, gibt es nicht.)*
- [x] **Einfache Dringlichkeits-Rückmeldung:** Die Frage „War … passend?“ steht unter der Terminwahl und ist eingeklappt, außer bei dringenden Anfragen oder gesperrten Kunden.
- [ ] **Inline-SMS-Bestätigung im Notfall:** Wählt ein Kunde ohne bestätigte Nummer *Notfall* oder *Kurzfristig*, kann er seine Nummer direkt im Anfrage-Flow bestätigen, ohne Text oder Fotos zu verlieren.  
  *Teilweise:* Die Bestätigung steht auf der Anfrageseite. Wer vorher schon Text oder Fotos eingegeben hat, verliert sie dabei.
- [ ] **Verständliche Preisregeln:** Zuschläge und Rabatte werden klar benannt (ohne Plus-/Minus-Logik) und vor dem Absenden beim jeweiligen Handwerker angezeigt.
- [ ] **Keine technischen Pfade in Meldungen:** Fehler- und Hinweistexte enthalten echte Links statt roher URL-Pfade wie `(/profil)`.

## Betroffene Bereiche

- `src/phone.ts`, `src/pricing.ts`
- `src/app/anfrage/page.tsx`, `src/app/profil/telefon.tsx`, `src/app/suche/page.tsx`, `src/app/inserat/page.tsx`
