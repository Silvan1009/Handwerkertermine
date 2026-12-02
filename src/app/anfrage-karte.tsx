import { CATEGORY_LABELS } from "../availability";
import { RATINGS } from "../db/schema";
import { formatConditions } from "../pricing";
import { canCancel, isDone, isLive, statusOf, turnOf, type RequestCard, type User } from "../requests";
import type { CardTimes } from "../slots";
import { formatLocal as time, formatRange } from "../time";
import { APPEALABLE, RATING_LABELS, RESTRICTED, appealDeadline, type Standing } from "../urgency";
import * as a from "./actions";
import { Bilanz } from "./ui";
import { DauerWahl, EigeneZeitFelder, HalbtageVorschlagen, UhrzeitenVorschlagen, Zusage } from "./zeitwahl";

type Props = {
  r: RequestCard;
  user: User;
  /** Zeiten zum Antippen – nur bei offenen Anfragen (siehe cardTimes). */
  times?: CardTimes;
  /** Bewertungsbilanz des Kunden (für den Handwerker). */
  standing?: Standing;
  /** Antwort-Link: Es geht nur um den Termin – Storno, Bewertung und Einspruch brauchen eine Anmeldung. */
  answerKey?: string;
};

/** Eine Anfrage mit allem, was der User gerade tun kann. Erledigte sind eingeklappt. */
export function AnfrageKarte(props: Props) {
  const { r, user, answerKey } = props;
  const turn = turnOf(r, user.id);
  const isKunde = user.role === "kunde";
  const titel = (
    <>
      <b>{isKunde ? r.craftsman.name : r.customer.name}</b> · {statusOf(r)} · {CATEGORY_LABELS[r.urgency]}
      {r.urgencyRating && !answerKey && (
        <> · Einschätzung bewertet:{" "}
          {r.appeal === "zurueckgenommen" ? <s>{RATING_LABELS[r.urgencyRating]}</s> : RATING_LABELS[r.urgencyRating]}
        </>
      )}
    </>
  );
  if (!answerKey && isDone(r, user.id, undefined, props.standing?.locked))
    return (
      <article className="card erledigt">
        <details>
          <summary>{titel}</summary>
          <Inhalt {...props} />
        </details>
      </article>
    );
  return (
    <article className="card">
      {turn && <p className={`turn ${turn}`}>Termin: {turn === "du" ? "du bist" : `${isKunde ? "Handwerker" : "Kunde"} ist`} dran</p>}
      <p className="titel">{titel}</p>
      <Inhalt {...props} />
    </article>
  );
}

function Inhalt({ r, user, times, standing, answerKey }: Props) {
  const isKunde = user.role === "kunde";
  return (
    <div className="split">
      <div>
        {standing && <Bilanz standing={standing} titel="Kunde bisher" />}
        <p className="beschreibung">{r.description}</p>
        {r.images.length > 0 && (
          <p className="fotos">
            {r.images.map(({ id }) => {
              const src = `/bild/${id}${answerKey ? `?key=${encodeURIComponent(answerKey)}` : ""}`;
              return <a key={id} href={src}><img src={src} alt="Foto zur Anfrage" /></a>;
            })}
          </p>
        )}
        {/* In der Buchung geltende Rabatte/Aufschläge – Abrechnung erfolgt außerhalb der App. */}
        {r.conditions.length > 0 && <p>💶 Konditionen dieser Buchung: {formatConditions(r.conditions)}</p>}
      </div>
      <div>
        <Terminwahl r={r} user={user} times={times} answerKey={answerKey} />
        {!answerKey && (
          <>
            {isKunde && <Storno r={r} />}
            <Bewertung r={r} isKunde={isKunde} locked={standing?.locked} />
          </>
        )}
      </div>
    </div>
  );
}

/** Alles rund um den Termin – das Einzige, was auch über einen Antwort-Link geht. */
function Terminwahl({ r, user, times, answerKey }: Props) {
  const isKunde = user.role === "kunde";
  const other = isKunde ? "Handwerker" : "Kunde";
  const now = new Date();
  const fromOther = r.options.filter((o) => isLive(o, r.customerId, now) && o.proposedById !== user.id);
  const hidden = (
    <>
      <input type="hidden" name="requestId" value={r.id} />
      {answerKey && <input type="hidden" name="key" value={answerKey} />}
    </>
  );
  // Wunschzeiten des Kunden sieht der Handwerker als Uhrzeiten zum Antippen, nicht noch einmal in der Liste
  const isWish = (o: RequestCard["options"][number]) => o.kind === "zeitfenster" && o.proposedById === r.customerId;
  const wishes = times?.role === "handwerker" && times.choices[0].wishes.length > 0;
  const listed = r.options.filter((o) => !o.rejected && !(isWish(o) && (r.chosenOptionId || (wishes && o.end > now))));
  const frueher = r.options.filter((o) => o.rejected);
  const zeile = (o: RequestCard["options"][number]) =>
    `${o.kind === "termin" ? "Termin" : isWish(o) ? "Wunschzeit" : "Zeitfenster"} ${formatRange(o.start, o.end)}`;
  const knopf = fromOther.length > 0 ? "Stattdessen vorschlagen" : "Vorschlagen";

  return (
    <div className="zeitwahl">
      {listed.length > 0 && (
        <ul className="termine">
          {listed.map((o) => (
            <li key={o.id} className={o.id === r.chosenOptionId ? "gewaehlt" : undefined}>
              <span>
                {zeile(o)}
                <small> (von {o.proposedById === user.id ? "dir" : other})</small>{" "}
                {o.id === r.chosenOptionId && "✅"}
              </span>
              {times && o.proposedById !== user.id && !isWish(o) && (o.start > now ? (
                <form action={a.chooseAction}>
                  {hidden}
                  <button name="optionId" value={o.id} className="primary">Annehmen</button>
                </form>
              ) : <small>vorbei</small>)}
            </li>
          ))}
        </ul>
      )}
      {frueher.length > 0 && (
        <details className="frueher">
          <summary>Frühere Vorschläge ({frueher.length})</summary>
          <ul>{frueher.map((o) => <li key={o.id}><s>{zeile(o)}</s></li>)}</ul>
        </details>
      )}
      {times?.role === "handwerker" && (
        <>
          <DauerWahl minutes={times.minutes} name={`dauer-${r.id}`} />
          {wishes && <Zusage choices={times.choices} hidden={hidden} />}
        </>
      )}
      {times && (
        <details className="andere" open={!isKunde && fromOther.length === 0 && turnOf(r, user.id) === "du"}>
          <summary>{fromOther.length > 0 ? "Passt nichts? Andere Zeiten" : isKunde ? "Weitere Wunschzeiten" : "Zeiten vorschlagen"}</summary>
          {times.role === "kunde"
            ? <HalbtageVorschlagen halves={times.halves} hidden={hidden} knopf={knopf} />
            : <UhrzeitenVorschlagen choices={times.choices} hidden={hidden} knopf={knopf} />}
          {fromOther.length > 0 && (
            <form action={a.rejectAction}>
              {hidden}
              <button>Nur ablehnen</button>
            </form>
          )}
          <details>
            <summary>Eigene Zeit</summary>
            <form action={a.proposeAction} aria-label="Eigene Zeit">
              {hidden}
              <label className="feld">
                Art
                <select name="kind">
                  <option value="termin">Fester Termin</option>
                  <option value="zeitfenster">Zeitfenster</option>
                </select>
              </label>
              <EigeneZeitFelder />
              <button>Eigene Zeit vorschlagen</button>
            </form>
          </details>
        </details>
      )}
    </div>
  );
}

function Storno({ r }: { r: RequestCard }) {
  if (r.cancelledAt) return null;
  if (canCancel(r))
    return (
      <form action={a.cancelAction} className="knoepfe">
        <button name="requestId" value={r.id} className="danger">Stornieren</button>
      </form>
    );
  return r.options.some((o) => o.id === r.chosenOptionId && o.start > new Date()) && (
    <p><small>Stornierung nur bis 24 h vor dem Termin möglich</small></p>
  );
}

/** Dringlichkeit bewerten und Einspruch. Die Frage fällt nur auf, wenn sie zählt: bei dringenden Anfragen oder einer Sperre. */
function Bewertung({ r, isKunde, locked }: { r: RequestCard; isKunde: boolean; locked?: boolean }) {
  const frage = (
    <form action={a.rateAction} className="knoepfe">
      <input type="hidden" name="requestId" value={r.id} />
      <span className="frage">War „{CATEGORY_LABELS[r.urgency]}“ passend?</span>
      {RATINGS.map((x) => <button key={x} name="rating" value={x}>{RATING_LABELS[x]}</button>)}
    </form>
  );
  return (
    <>
      {!isKunde && !r.urgencyRating && (locked || RESTRICTED.includes(r.urgency) ? (
        <div className="einspruch">{frage}</div>
      ) : (
        <details className="einspruch">
          <summary>Dringlichkeit bewerten</summary>
          {frage}
        </details>
      ))}
      {r.appeal && (
        <p className="einspruch">
          ⚖️ {r.appeal === "offen" ? "Einspruch offen" : r.appeal === "zurueckgenommen" ? "Einspruch erfolgreich – Bewertung zurückgenommen" : "Einspruch abgelehnt – Bewertung bleibt"}
          : „{r.appealReason}“
          {r.appeal === "offen" && r.appealedAt && (
            <><br /><small>⏳ {appealDeadline(r.appealedAt).getTime() > Date.now()
              ? `Frist bis ${time(appealDeadline(r.appealedAt))} (ohne Entscheidung zählt die Bewertung danach wieder)`
              : "Einspruchsfrist abgelaufen – Bewertung zählt wieder (Entscheidung weiterhin möglich)"}</small></>
          )}
        </p>
      )}
      {!isKunde && r.appeal === "offen" && (
        <form action={a.decideAppealAction} className="knoepfe">
          <input type="hidden" name="requestId" value={r.id} />
          <button name="decision" value="zurueckgenommen">Bewertung zurücknehmen</button>
          <button name="decision" value="bestaetigt">Bewertung bestätigen</button>
        </form>
      )}
      {isKunde && !r.appeal && r.urgencyRating && APPEALABLE.includes(r.urgencyRating) && !r.craftsman.deletedAt && (
        <form action={a.appealAction} className="einspruch">
          <input type="hidden" name="requestId" value={r.id} />
          <label className="feld">
            Nicht einverstanden?
            <input name="reason" maxLength={500} required placeholder="Begründung" aria-label="Begründung für den Einspruch" />
          </label>
          <button>Einspruch einlegen</button>
        </form>
      )}
    </>
  );
}
