# Schleifen-Logbuch
Ziel: Plan „Die App fragt nie, was sie selbst weiß“ (Baseline 9d4dca7: 143 Unit, 25 E2E, tsc 0)

i | Änderung | VERDICT | Score
1 | Plan komplett umgesetzt | FAIL (Gründe für Kunden sichtbar, heute ohne Notfall, Eingaben gehen verloren, toter Code) | 4/6
2 | Alle 4 Blocker + Hinweise 5-8 (Teil) und 10 behoben | FAIL (neu: Entwürfe können den Serverspeicher füllen) | 5/6
3 | Entwürfe begrenzt, Ladezeit, max. 10 Jahre (219 Unit, 36 E2E) | PASS (keine Blocker; Hinweis: Zeittest unter Last instabil) | 6/6
Endstand nach dem PASS: nur Tests geändert (Rechenschritte statt Zeit, Feldlängen), nicht erneut vom Evaluator geprüft. Eigene Prüfung: 220 Unit, 36 E2E (3x), tsc 0, Build ok, 32/32 Mutationen.

## Schleife 2: Copilot-Änderungen übertragen
Baseline 02ec15a: 220 Unit, 36 E2E, tsc 0; untracked nur graphify-out/. Quelle (nur lesen): Worktree silvan1009-miniature-bassoon.
Abnahme: npm test, npx tsc --noEmit, npm run build, npm run e2e grün; genau eine Migration; übertragene Punkte durch Tests belegt; bestehende Zusagen (README, Datenschutz) unverändert gültig. Max. 5 Iterationen, Abbruch nach 2 ohne Fortschritt.
Bewusst nicht übernommen: bodySizeLimit 25mb (ohne JavaScript bis 5 x 10 MB), returnTo-Filter (Suche liegt jetzt auf /suche), reine Umbauten ohne Wirkung, Index requests_appeal_due (lenkte die Bewertungsabfrage um; nutzt nur der 10-Minuten-Job). Ebenfalls nicht: Begrenzung/Sortierung und Überlappungsschutz im Fristen-Job (Zuschlag ist schon atomar), unstable_rethrow (die Aktionen leiten innerhalb von run nicht um), eigenes Limit fürs Ablehnen (nur möglich, solange offene Vorschläge da sind), genauere Meldungen nach gescheiterter Annahme (vorhandene Meldung reicht). Abweichend: 200 statt 20 Vorschläge je Anfrage (ein Kunde schickt bis zu 30 auf einmal), 20 statt 30 Vorschlags-Mails je Stunde, gezählt je Absender und Anfrage.
Rot vor der Umsetzung: 53 von 269 Unit-Tests.

i | Änderung | VERDICT | Score
1 | Copilot-Punkte übertragen (269 Unit, 37 E2E) | FAIL (Test-Postfach mit SMTP_URL tot; standingsOf scannt requests; Testlücken) | 6/8
2 | Postfach, Bewertungsabfrage als UNION + Index, Testlücken (273 Unit, 38 E2E) | FAIL (Abfrage nutzt ab 5 Kunden den Einspruch-Index und liest fast alles) | 7/8
3 | Einspruch-Index entfernt, Plan-Test mit voller Seite (273 Unit, 38 E2E) | PASS (keine Blocker; Hinweise: ANALYZE-Sonderfall, logout-finally ohne Test) | 8/8
