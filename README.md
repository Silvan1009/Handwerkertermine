# Handwerkertermine

**Leitidee: Die App fragt nie, was sie selbst weiß.**

Kunde tippt in der Anfrage an, wann es ihm passt (optional mit bis zu 5 Fotos) → Handwerker tippt auf eine freie Uhrzeit darin →
**der Termin steht**. Passt nichts, schlägt eine Seite andere Zeiten vor und die andere nimmt an, lehnt ab oder macht einen
Gegenvorschlag. Jeder Schritt benachrichtigt die Gegenseite per Mail, und antworten kann man direkt aus der Mail – ohne Anmeldung.
Kunden können Anfragen stornieren (bestätigte Termine bis 24 h vorher). Handwerker pflegen nur ihren Kalender (externe Termine,
Blocker, max. Termine pro Tag); „frei ab …“ in der Suche und die wählbaren Zeiten ergeben sich daraus.

Next.js (App Router, Server Actions) · Drizzle + SQLite/libSQL · Zod · Nodemailer · Vitest.

```bash
npm i
npm run db:setup # DB neu anlegen + Testdaten (db:reset: zusätzlich Migration aus dem Schema neu erzeugen)
npm run dev      # http://localhost:3000
npm test         # Unit-Tests (Vitest, < 2 s)
npm run e2e      # Smoke-Test im echten Browser (Playwright, startet die App selbst)
```

**Anmelden in der Entwicklung** (ein Feld, auch zum Registrieren): E-Mail eingeben (z. B. `erika@example.com` oder `mueller@example.com` aus dem Seed) –
ohne `SMTP_URL` erscheinen alle Mails samt Login-Link im Terminal von `npm run dev`. Konfiguration: siehe `.env.example`.

## Auf dem Handy testen (GitHub Codespaces)

Läuft komplett im Handy-Browser – keine IDE, keine Installation.

1. Im Handy-Browser bei GitHub angemeldet diesen Link öffnen und **„Create codespace“** tippen:
   <https://codespaces.new/silvan1009/handwerkertermine/tree/ccr-301f6937-hcwqpf?quickstart=1>
2. Beim ersten Mal 2–3 Minuten warten: Pakete, Datenbank und Testdaten werden eingerichtet, die App startet automatisch.
3. App öffnen: im Codespace unten den Tab **„Ports“** → Zeile **„App (3000)“** → 🌐 „Im Browser öffnen“.
   Alternativ direkt die Adresse aufrufen: In der Codespace-Adresse `https://<name>.github.dev` das
   `.github.dev` durch **`-3000.app.github.dev`** ersetzen.
4. Anmelden: z. B. `erika@example.com` (Kundin) oder `mueller@example.com` (Handwerker) eingeben →
   **„📬 Test-Postfach öffnen“** → **„👉 Link öffnen“**. Im Postfach landen auch alle Benachrichtigungen.
5. Zweite Rolle gleichzeitig testen: zweiten Tab im Inkognito-Modus öffnen.

Gut zu wissen: Der Codespace stoppt nach 30 Min. ohne Nutzung und startet die App beim Fortsetzen von selbst.
Neuen Stand holen: im Codespace-Terminal `git pull && npm i && npm run db:setup` (die App lädt sich selbst neu).
Das Postfach zeigt die letzten 50 Mails und leert sich bei jedem Neustart der App.

## Aufbau

| Datei | Zweck |
|---|---|
| `src/requests.ts` | Fachlogik: Anfragen, Zusagen mit einem Tipp (`pickTime`), Vorschläge, Annehmen, Ablehnen, Berechtigungen, Benachrichtigungen, Antwort-Links. |
| `src/slots.ts` | Zeiten zum Antippen: Halbtage, freie Uhrzeiten, „frei ab“, gemerkte Dauer. |
| `src/availability.ts` | Suche nach Gewerk, PLZ/Ort und Notfall, früheste freie zuerst; Blättern (`paged`, 20 pro Seite). |
| `src/profile.ts` + `src/app/profil/` | Profil bearbeiten: Name, Gewerk, PLZ, Ort (E-Mail und Rolle fest); Handynummer bestätigen; Konto löschen. |
| `src/instrumentation.ts` | Hintergrund-Job: Mail bei abgelaufener Einspruchsfrist (`notifyExpiredAppeals` in `src/requests.ts`). |
| `src/phone.ts` | Handynummer per SMS-Code bestätigen (stateless, nur HMAC-Hash gespeichert); Pflicht für Notfall/kurzfristig. |
| `src/deletion.ts` | Konto löschen: anonymisieren, offene/künftige Termine stornieren + Mail, Fotos/Kalender/Profil entfernen. |
| `src/urgency.ts` | Dringlichkeit aus den Wunschzeiten (`urgencyOf`) und ihr Scoring (siehe unten). |
| `src/pricing.ts` | Rabatte/Aufschläge (je Dringlichkeit, App-Buchung, Erstkunde; % oder €) und welche bei einer Buchung gelten. |
| `src/calendar.ts` | Kalender: externe Termine, Blocker, Termine pro Tag und **die eine Regel für „frei“** (`conflict`) – für angebotene Zeiten wie fürs Buchen. |
| `src/app/anfrage-karte.tsx`, `zeitwahl.tsx` | Anfragekarte (Startseite und Antwort-Link) und die antippbaren Zeiten. |
| `src/app/suche/`, `src/app/anfrage/` | Handwerker suchen und anfragen; `src/app/entwurf.ts` bewahrt die Eingaben nach einem Fehler auf (nur im Speicher, 10 Min., je Nutzer einer, höchstens 1000). |
| `src/app/antwort/[token]/` | Antworten aus der Mail ohne Anmeldung – nur für eine Anfrage (`asParticipant` in `src/app/run.ts`). |
| `src/app/willkommen/` | Letzter Schritt der Registrierung. |
| `src/app/kalender/` | Kalenderansicht für Handwerker (Monatsraster + Tagesdetail). |
| `src/app/datenschutz/` | Datenschutz-Hinweise (Entwurf) – Daten, Sichtbarkeit, Bewertung, Sperre, Einspruch. |
| `src/accounts.ts` | Ein Link für Anmelden und Registrieren, signierte Tokens (HMAC, stateless). |
| `src/context.ts` | `Ctx` = alle Abhängigkeiten (DB, Mailer, Ratelimit, URL, Secret). Fachlogik bekommt ihn als Parameter. |
| `src/errors.ts` | `UserError` = Fehler, deren Text der Nutzer sehen darf. Alles andere wird nur geloggt. |
| `src/time.ts` | Termine sind immer Europe/Berlin – unabhängig von der Zeitzone des Servers. |
| `src/ratelimit.ts` | Spam-Bremse (In-Memory, pro Instanz). |
| `src/auth.ts` / `src/app/login/` | Session-Cookie und Bestätigungsseite für Login-Links – die einzigen Stellen mit Next-spezifischem Auth-Code. |
| `src/*.test.ts` | Tests gegen echte In-Memory-SQLite + Mail-Postfach (`src/test-ctx.ts`) – keine Mocks. |
| `e2e/*.e2e.ts` | Browser-Tests (parallel); scheitern auch bei Fehlern in der Browser-Konsole. Neue Tests legen über `registerAndLogin` (`e2e/helpers.ts`) eigene Nutzer an, statt Seed-Nutzer zu verändern; `anfragen` stellt eine Anfrage, `eigeneZeit` schlägt feste Daten vor. |
| `src/app/image-picker.tsx` | Einzige Client-Komponente: verkleinert Fotos vor dem Upload im Browser auf max. 1600 px. |
| `src/app/inserat/` | Inserat der Handwerker: was Kunden sehen, Notfälle, Termine pro Tag, Rabatte & Aufschläge. |
| `src/app/globals.css` | Das gesamte Design (Farben, Knöpfe, Karten, Handy/Computer) und per `:has()`, was beim Antippen sichtbar wird – Gestaltungsregeln stehen oben in der Datei. |
| `src/app/ui.tsx` | Navigation und Statusmeldung, von allen Seiten genutzt. |
| `src/app/bild/[id]/route.ts` | Liefert Fotos aus (in der DB gespeichert) – nur an Kunde und Handwerker der Anfrage. |
| `src/app/**` | Dünne UI: wenige Seiten ohne eigene Fachlogik, Server Actions rufen nur die Fachlogik auf. |

Designentscheidungen:
- **Vorschläge sind symmetrisch:** jede Seite kann vorschlagen, annehmen kann nur die Gegenseite. Wunschzeiten sind schlicht Zeitfenster
  des Kunden. Ein eigener Vorschlag ersetzt die offenen der Gegenseite – so ist **immer genau eine Seite dran**.
- **Ein Tipp, und der Termin steht** (`pickTime`): Mit der Wunschzeit hat der Kunde schon zugestimmt. Eine konkrete Uhrzeit, die ganz in
  **einer** offenen Wunschzeit liegt, ist sofort bestätigt. Als Ganzes kann man eine Wunschzeit nicht annehmen.
- **Wunschzeiten:** Mo–Fr vormittags (8–12) oder nachmittags (12–18), von morgen bis Tag 21; „heute“ geht nur als Notfall (ein Fenster
  über 24 h, nur bei Handwerkern mit Häkchen). Alles andere geht über „Eigene Zeit“ –
  in einer neuen Anfrage als Auswahl (ab morgen, 60 Tage, auch Wochenenden), damit sich nichts Ungültiges absenden lässt. In einer Wunschzeit genügt eine freie Stunde;
  beim Zusagen wird immer voll geprüft.
- **Was angeboten wird, lässt sich auch buchen:** `conflict` in `src/calendar.ts` entscheidet über beides (`src/slots.test.ts`).
- **Kunden sehen je Halbtag nur frei oder belegt** – nie Titel oder Gründe. Auch Fehlermeldungen sagen ihnen nur, dass etwas nicht frei
  ist (`reasonFor`); der Handwerker sieht den genauen Grund. Ein ungepflegter Kalender gilt als frei; gegen
  Überlastung hilft ein Blocker mit Enddatum. Zugesagt wird nie automatisch.
- **Kein eigener Client-Code für die Zeitwahl:** Dauer, Dringlichkeit und Hinweise schaltet CSS (`:has()`) um. Die Dauer gehört
  zu keinem Formular (Enter sendet dort nichts ab), und jede Dauer hat ihr eigenes – abgeschickt wird nur, was sichtbar ist.
- **Status wird abgeleitet**, nicht gespeichert (`statusOf`) – ebenso, wer beim Termin am Zug ist (`turnOf`, im UI „du bist dran“;
  `myTurn` ist dasselbe in SQL für Sortierung und Zähler).
- **Antwort-Links** in Terminmails gelten 7 Tage für genau eine Anfrage: nur annehmen, zusagen, vorschlagen, ablehnen und deren Fotos.
  Sie melden nicht an und ändern beim Öffnen nichts. Bewusst nicht an `sessionVersion` gebunden (sie sollen auch nach dem Abmelden
  gehen); geprüft wird bei jedem Aufruf, ob das Konto besteht und beteiligt ist. Wer die Mail weiterleitet, gibt diese Rechte weiter.
  Die Seite sendet `Referrer-Policy: same-origin` – mit `no-referrer` lehnt Next Formulare ohne JavaScript ab (`Origin: null`).
- **Login-Links** sind 15 Min. gültig und bis dahin mehrfach nutzbar – damit machen Link-Vorschauen von Mailprogrammen sie nicht kaputt.
  Das Öffnen meldet noch niemanden an, erst der Knopf auf `/login` (Mail-Scanner, untergeschobene Links).
- **Ein Feld für Anmelden und Registrieren:** Die Antwort im Browser ist immer gleich. Unbekannte Adressen bekommen einen Link zu
  `/willkommen` (1 Stunde gültig); das Konto entsteht erst beim Absenden, die Adresse stammt nur aus dem Link.
- **Abmelden** beendet alle Sitzungen des Users (auch auf anderen Geräten oder mit gestohlenem Cookie) und entwertet vorher
  verschickte Login- und Registrierungslinks.
- **Statusmeldungen** in der URL sind signiert – manipulierte `?flash=`-Links zeigen nichts an.
- **Limits:** 5 Login-/Registrierungslinks pro Adresse und Stunde, 10 Anfragen pro Kunde und Tag, 20 Vorschlags-Mails pro Anfrage,
  Absender und Stunde, höchstens 200 Vorschläge je Anfrage.
- **Abgelaufene Vorschläge** zählen nicht mehr: Termine und eigene Zeitfenster des Handwerkers ab ihrem Beginn, Wunschzeiten des
  Kunden ab ihrem Ende.
- **Fotos** zählen nach ihrem Inhalt (Dateikennung), nicht nach dem gemeldeten Typ.
- **Produktion** verlangt `AUTH_SECRET` und `PHONE_SECRET` (je mindestens 32 Zeichen) und `SMTP_URL`. Fehlt etwas, meldet der
  Server das beim Start und beantwortet jede Anfrage mit einem Fehler.
- **Mailfehler** werden geloggt, kippen aber keine bereits gespeicherte Aktion.

### Dringlichkeits-Scoring

Die Dringlichkeit ergibt sich aus der **spätesten** Wunschzeit (Berliner Kalendertage): bis 3 Tage kurzfristig, bis 10 Tage normal,
danach später. Wer mehr Spielraum lässt, fragt also automatisch weniger dringend an; nur „Notfall“ wählt der Kunde selbst. Die Anzeige
vor dem Absenden steckt in `globals.css`, maßgeblich ist `urgencyOf`. Der Handwerker bewertet die Dringlichkeit einmalig – jederzeit,
auch ohne Annahme oder nach Storno (gerade übertriebene Notfälle sollen bewertbar sein):

| Bewertung | Punkte |
|---|---|
| 👍 passend | +1 |
| 👎 übertrieben | −2 |
| ❌ stark übertrieben | −5 |
| ⬇️ dringender als angegeben | 0 – nur Übertreibung wird bestraft |

- Startguthaben **3**, es zählen nur die **letzten 10** Bewertungen → eine Sperre ist immer vorübergehend
- Score **< 0** → keine Notfall- oder kurzfristigen Anfragen; normale/spätere Termine bleiben möglich und heben die Sperre mit 👍 wieder auf
- Der Kunde bekommt bei jeder Bewertung eine Mail, bei Sperre mit Hinweis, wie er sie wieder aufhebt
- **Einspruch** gegen 👎/❌ (einmal, mit Begründung): Bis der Handwerker entscheidet, zählt die Bewertung nicht – höchstens
  **7 Tage**, danach zählt sie wieder. Er kann sie (auch später) zurücknehmen (zählt nie) oder bestätigen (zählt). Beide Seiten bekommen Mails –
  auch bei **Fristablauf**: Ein Hintergrund-Job (`src/instrumentation.ts`: kurz nach dem Start, danach alle 10 Min.) verschickt sie genau einmal je Einspruch.
- **Bewertungen hängen an der Handynummer:** Notfall-/kurzfristige Anfragen nur mit per SMS bestätigter Nummer; eine Nummer
  gehört höchstens einem aktiven Konto; Bewertungen aller Konten mit derselben Nummer (auch gelöschter) werden zusammengezählt
  → eine Sperre lässt sich weder mit einem neuen Konto noch durch Löschen umgehen.
- Handwerker sehen bei jeder Anfrage die Bilanz des Kunden in einem Satz („4 von 5 ohne Übertreibung“, `summaryOf`), Kunden ihre eigene
  im Profil; eine Sperre ist immer sichtbar. Offen gefragt wird nur bei dringenden Anfragen oder gesperrten Kunden. Erklärt auf `/datenschutz`

Stellschrauben: `RATING_POINTS`, `START`, `WINDOW` in `src/urgency.ts`, Beispiele als Tabelle in `src/urgency.test.ts`.
Werden die Regeln geändert, auch den Text auf `src/app/datenschutz/page.tsx` anpassen.

### Rabatte & Aufschläge (ohne Auftragspreise)

Handwerker hinterlegen im Inserat Regeln – je Dringlichkeit (Aufschlag oder Rabatt), „Buchung über die App“ und „Erstkunde“
(nur Rabatte), jeweils in % oder €. Auftragspreise gibt es in der App bewusst nicht; abgerechnet wird außerhalb.

- Bei jeder Buchung werden die geltenden Regeln als **Snapshot** in der Buchung gespeichert (`requests.conditions`)
- Kunde und Handwerker sehen sie nur in der jeweiligen Buchung
- **Erstkunde** = noch kein bestätigter Auftrag dieses Kunden bei diesem Handwerker zum Zeitpunkt der Anfrage

### Storno & Kalender

- **Storno:** nur der Kunde; unbestätigte Anfragen jederzeit, bestätigte nur, wenn der Termin (bzw. Beginn des Zeitfensters)
  noch ≥ 24 h entfernt ist. Danach sind keine Aktionen mehr möglich, der Handwerker bekommt eine Mail.
- **Buchbarkeit:** Jeder Vorschlag (auch Gegenvorschläge des Kunden), jede Zusage und jede Annahme wird geprüft: blockiert? Überschneidung
  mit App- oder externem Termin? Tageslimit erreicht? Kunden sehen dabei keine privaten Details des Handwerkers.
- **Termine pro Tag** zählt App- und externe Termine am Berliner Kalendertag ihres Beginns; Stornierte zählen nicht.
- **Keine Doppelbuchung:** Annahme und Zusage nutzen dieselbe bedingte SQL-Anweisung (`confirmation`) – auch gleichzeitig gewinnt nur
  eine, und es bleibt kein verwaister Termin.
- **Erstkundenrabatt** gilt genau einmal je Kunde und Handwerker (stornierte Aufträge zählen nicht; bei parallelen Anfragen
  verliert die später bestätigte den Rabatt – atomar in derselben Anweisung).

Schema ändern: `src/db/schema.ts` anpassen → `npm run db:reset`. Die App ist nicht produktiv: Es gibt genau eine
Migration, die bei jeder Schemaänderung komplett neu erzeugt wird – keine Rücksicht auf Bestandsdaten.

## Noch nicht umgesetzt

- Echter SMS-Versand: Es ist kein Anbieter angebunden – Codes landen (in der Entwicklung) im Test-Postfach.
- Der Fristen-Job läuft per Timer im Server-Prozess (eine langlebige Instanz). Für mehrere Instanzen oder Serverless bräuchte es einen externen
  Zeitplaner, der `notifyExpiredAppeals` aufruft – die Funktion ist idempotent und dafür bereit.
