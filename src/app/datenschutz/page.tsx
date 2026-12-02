import { RATING_LABELS } from "../../urgency";

export const metadata = { title: "Datenschutz – Handwerkertermine" };

/** Verständliche Datenschutz-Hinweise – statisch, ohne Login. */
export default function Datenschutz() {
  return (
    <div className="prosa">
      <h2>🔒 Datenschutz</h2>
      <p><b>Entwurf:</b> Diese Seite erklärt in einfachen Worten, was die App mit deinen Daten macht. Sie ist keine Rechtsberatung und
        ersetzt keine geprüfte Datenschutzerklärung.</p>

      <h3>Welche Daten wir speichern</h3>
      <ul>
        <li><b>Konto:</b> Name, E-Mail-Adresse, Rolle (Kunde oder Handwerker), optional PLZ und Ort; bei Handwerkern zusätzlich Gewerk,
          Preisregeln, ob sie Notfälle annehmen, und die maximale Zahl an Terminen pro Tag. Bei der Registrierung steckt deine
          E-Mail-Adresse nur im Link, den wir dir schicken – das Konto entsteht erst, wenn du das Formular absendest.</li>
        <li><b>Anfragen:</b> Beschreibung, deine Wunschzeiten und die daraus abgeleitete Dringlichkeit, Terminvorschläge, der bestätigte Termin, Stornierungen und die
          bei der Buchung geltenden Rabatte und Aufschläge.</li>
        <li><b>Nicht abgesendete Anfragen:</b> Lässt sich eine Anfrage nicht absenden, bleiben Text und Zeiten höchstens 10 Minuten im
          Arbeitsspeicher, damit du sie nicht neu eingeben musst. Fotos gehören nicht dazu.</li>
        <li><b>Fotos</b>, die du einer Anfrage anhängst (höchstens 5, im Browser vorher verkleinert).</li>
        <li><b>Kalender</b> der Handwerker: externe Termine und Blocker mit optionalem Titel.</li>
        <li><b>Handynummer</b> (freiwillig, nötig für Notfall- und kurzfristige Anfragen): Wir speichern sie <b>nicht im
          Klartext</b>, sondern nur einen nicht umkehrbaren Hash und die letzten zwei Ziffern zur Anzeige. Die Nummer selbst
          verwenden wir nur, um den Bestätigungscode per SMS zu schicken.</li>
        <li><b>Anmeldung:</b> ein Sitzungs-Cookie, damit du angemeldet bleibst. Wir setzen keine Werbe- oder Tracking-Cookies.</li>
      </ul>

      <h3>Wer was sieht</h3>
      <ul>
        <li>Eine Anfrage samt Fotos sehen nur der Kunde und der angefragte Handwerker – sonst niemand.</li>
        <li>Kunden sehen bei der Suche Name, Gewerk und PLZ/Ort der Handwerker, ob sie Notfälle annehmen und ab wann sie frei sind.
          Bei einer Anfrage sehen sie für die nächsten 3 Wochen je Vormittag und Nachmittag, ob der Handwerker <b>frei oder
          belegt</b> ist – nie warum oder mit wem. Beides berechnet die App aus dem Kalender. Schlägt ein Kunde eine eigene Zeit
          vor oder nimmt er einen Vorschlag an, erfährt er höchstens, dass dieser Zeitraum nicht frei ist.</li>
        <li><b>Deine Wunschzeiten sind verbindlich:</b> Der Handwerker kann innerhalb einer offenen Wunschzeit (beim Notfall: in den
          nächsten 24 Stunden) direkt einen Termin fest zusagen. Bis dahin kannst du die Anfrage jederzeit stornieren, danach bis
          24 Stunden vor dem Termin.</li>
        <li>Handwerker sehen bei jeder Anfrage die bisherige <b>Bewertungsbilanz</b> des anfragenden Kunden (wie gut seine
          Dringlichkeitsangaben bisher gepasst haben).</li>
        <li>Die Einträge selbst – externe Termine und Blocker mit Titel und Uhrzeit – sieht nur der Handwerker.</li>
      </ul>

      <h3>Bewertung der Dringlichkeit und automatische Sperre</h3>
      <p>Wie dringend eine Anfrage ist, ergibt sich aus deinen Wunschzeiten: Es zählt die späteste (bis 3 Tage kurzfristig, bis 10
        Tage normal, danach später). Einen Notfall wählst du selbst aus. Vor dem Absenden siehst du, als was die Anfrage
        rausgeht. Der Handwerker kann diese Dringlichkeit einmal bewerten – jederzeit, auch vor
        der Bestätigung oder nach einer Stornierung:</p>
      <ul>
        <li>{RATING_LABELS.gut}: +1 Punkt</li>
        <li>{RATING_LABELS.schlecht}: −2 Punkte</li>
        <li>{RATING_LABELS.katastrophe}: −5 Punkte</li>
        <li>{RATING_LABELS.unterschaetzt}: 0 Punkte – nur Übertreibung wird bestraft</li>
      </ul>
      <p>Jeder startet mit 3 Punkten, es zählen nur die letzten 10 Bewertungen. Fällt der Stand unter 0, sperrt die App
        <b> automatisch</b> Notfall- und kurzfristige Anfragen. Normale und spätere Termine bleiben möglich; gut bewertete heben die
        Sperre wieder auf. Über jede Bewertung bekommst du eine Mail.</p>
      <p><b>Einspruch:</b> Gegen eine Bewertung als übertrieben oder stark übertrieben kannst du bei der Anfrage einmal Einspruch
        mit Begründung einlegen. Solange der Handwerker nicht entschieden hat, zählt die Bewertung nicht – höchstens aber
        <b>7 Tage</b> ab dem Einspruch; danach zählt sie wieder. Er kann auch später noch entscheiden: Nimmt er die Bewertung zurück,
        zählt sie nie; bestätigt er sie, zählt sie. Beide Seiten werden per Mail informiert – auch dann, wenn die Frist abläuft. Den Zeitpunkt deines Einspruchs
        speichern wir, um die Frist zu berechnen.</p>
      <p><b>Bewertungen hängen an der Handynummer:</b> Hast du eine Nummer bestätigt, werden Bewertungen aller Konten mit derselben
        Nummer zusammengezählt – auch die eines früher gelöschten Kontos. So lässt sich eine Sperre nicht mit einem neuen Konto
        umgehen. Eine Nummer kann immer nur bei einem aktiven Konto hinterlegt sein. Zu jeder Anfrage merken wir uns den Hash der
        Nummer, unter der sie gestellt wurde – ihre Bewertung zählt auch nach einem Nummernwechsel weiter für diese Nummer. Anfragen
        von vor deiner ersten Bestätigung ordnen wir dabei nachträglich der ersten Nummer zu.</p>

      <h3>E-Mails</h3>
      <p>Per SMS schicken wir nur den Bestätigungscode für deine Handynummer (10 Minuten gültig; höchstens 3 Codes und 5
        Eingabeversuche pro Stunde). Für den Versand erhält der SMS-Anbieter die Nummer.</p>
      <p>Wir schicken Login-Links und Benachrichtigungen (neue Anfrage, Vorschläge, Bestätigung, Absage, Stornierung, Bewertung,
        Einspruch, Ablauf der Einspruchsfrist) an deine E-Mail-Adresse. Benachrichtigungen enthalten die Beschreibung der Anfrage und bei Terminen die Zeiten. Newsletter oder Werbung
        verschicken wir nicht.</p>
      <p><b>Antworten direkt aus der Mail:</b> Mails zu Anfragen und Terminen enthalten einen persönlichen Link, mit dem du ohne
        Anmeldung antworten kannst. Er gilt 7 Tage und nur für diese eine Anfrage: Man sieht sie samt Fotos und kann Termine
        annehmen, zusagen, vorschlagen oder ablehnen – sonst nichts. Er gilt auch nach dem Abmelden, aber nicht mehr, wenn du dein
        Konto löschst. <b>Leite solche Mails nicht weiter:</b> Wer den Link hat, kann in deinem Namen antworten.</p>

      <h3>Wie lange wir speichern – Konto löschen</h3>
      <p>Deine Daten bleiben gespeichert, bis du dein Konto löschst. Das geht jederzeit unter <a href="/profil">Profil</a>
        (Bestätigung durch Eintippen von LÖSCHEN) und wirkt sofort:</p>
      <ul>
        <li>Name, E-Mail-Adresse, PLZ und Ort werden gelöscht; bei Handwerkern auch Gewerk, Inserat (Notfälle, Rabatte und
          Aufschläge, Termine pro Tag) und Kalender; bei Kunden alle Fotos, Anfragetexte und Einspruchsbegründungen.</li>
        <li>Offene und künftige Termine werden storniert, die Gegenseite bekommt eine Mail. Vergangene Termine bleiben beim
          Gegenüber als „Gelöschtes Konto“ sichtbar.</li>
        <li>Alle Sitzungen werden beendet; die E-Mail-Adresse kann danach neu registriert werden.</li>
        <li>Ist eine Handynummer bestätigt, bleiben ihr Hash und die Dringlichkeitsbewertungen gespeichert (die letzten zwei Ziffern
          werden gelöscht) – siehe oben, sonst ließe sich eine Sperre durch Löschen umgehen. Offene Einsprüche enden dabei: Löscht
          der Kunde sein Konto, bleibt die Bewertung; löscht der Handwerker seines, wird sie zurückgenommen.</li>
      </ul>

      <p><a href="/">Zurück zur App</a></p>
    </div>
  );
}
