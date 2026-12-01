import { Fragment } from "react";
import { CATEGORIES } from "../db/schema";
import { DURATIONS, DURATION_LABELS, OWN_HOURS, PART_LABELS, ownDays, type CardTimes, type Duration, type FreeHalf } from "../slots";
import { dayKey, formatDay, formatLocal, formatRange, formatTime, parseLocal } from "../time";
import { pickAction, proposeAction } from "./actions";
import type { Entwurf } from "./entwurf";

// Zeiten antippen statt eintippen – ohne Client-Code: Was gerade sichtbar ist, regelt globals.css über :has().

const GRUPPEN = { notfall: "", kurzfristig: "In 1–3 Tagen", normal: "In 4–10 Tagen", spaet: "Ab 11 Tagen" };

/** Halbtage zum Ankreuzen, gruppiert nach Dringlichkeit. Belegte sind gesperrt – warum, erfährt der Kunde nicht. */
export function HalbtagWahl({ halves, zeiten = [] }: { halves: FreeHalf[]; zeiten?: string[] }) {
  return CATEGORIES.map((urgency) => {
    const group = halves.filter((h) => h.urgency === urgency);
    return group.length > 0 && (
      <fieldset key={urgency} className="halbtage" data-dringlichkeit={urgency}>
        <legend>{GRUPPEN[urgency]}</legend>
        {[...new Set(group.map((h) => h.day))].map((day) => {
          const parts = group.filter((h) => h.day === day);
          return (
            <div key={day} className="tag">
              <span>{formatDay(parts[0].start)}</span>
              {parts.map((h) => {
                const value = `${h.start.toISOString()}/${h.end.toISOString()}`;
                return (
                  <label key={h.part} className="kachel">
                    <input
                      type="checkbox"
                      name="zeit"
                      value={value}
                      disabled={!h.free}
                      defaultChecked={h.free && zeiten.includes(value)}
                      aria-label={`${formatDay(h.start)}, ${PART_LABELS[h.part]}${h.free ? "" : " belegt"}`}
                    />
                    <span>{PART_LABELS[h.part]}{!h.free && <small> belegt</small>}</span>
                  </label>
                );
              })}
            </div>
          );
        })}
      </fieldset>
    );
  });
}

/** Eigene Zeit in einer neuen Anfrage: nur Auswahlfelder, also nie unvollständig, verkehrt herum oder in der Vergangenheit. */
export function EigeneZeitWahl({ now, entwurf }: { now: Date; entwurf?: Entwurf }) {
  const days = ownDays(now);
  return (
    <div className="eigene-zeit">
      <label className="feld">
        Eigene Zeit, z. B. am Wochenende (optional)
        <select name="eigenTag" defaultValue={days.some((d) => d.day === entwurf?.eigenTag) ? entwurf!.eigenTag : ""}>
          <option value="">keine</option>
          {CATEGORIES.map((urgency) => {
            const group = days.filter((d) => d.urgency === urgency);
            return group.length > 0 && (
              <optgroup key={urgency} label={GRUPPEN[urgency]} data-dringlichkeit={urgency}>
                {group.map(({ day }) => <option key={day} value={day}>{formatDay(parseLocal(`${day}T12:00`))}</option>)}
              </optgroup>
            );
          })}
        </select>
      </label>
      <div className="felder eigene-uhrzeit">
        <label className="feld">
          ab
          <select name="eigenVon" defaultValue={entwurf?.eigenVon || "10:00"}>{OWN_HOURS.map((h) => <option key={h} value={h}>{h} Uhr</option>)}</select>
        </label>
        <label className="feld">
          Zeitraum
          <select name="eigenDauer" defaultValue={entwurf?.eigenDauer || "240"}>
            {DURATIONS.map((d) => <option key={d} value={d}>{DURATION_LABELS[d]}</option>)}
          </select>
        </label>
      </div>
    </div>
  );
}

type HandwerkerZeiten = Extract<CardTimes, { role: "handwerker" }>;

/** Dauer für die Uhrzeiten darunter. Gehört absichtlich zu keinem Formular: So kann Enter hier nichts absenden. */
export const DauerWahl = ({ minutes, name }: { minutes: Duration; name: string }) => (
  <fieldset className="dauer">
    <legend>Wie lange brauchst du?</legend>
    {DURATIONS.map((d) => (
      <label key={d} className="kachel">
        <input type="radio" name={name} value={d} defaultChecked={d === minutes} />
        <span>{DURATION_LABELS[d]}</span>
      </label>
    ))}
  </fieldset>
);

/** Ein Tipp auf eine Uhrzeit in einer Wunschzeit des Kunden – der Termin steht. */
export const Zusage = ({ choices, hidden }: { choices: HandwerkerZeiten["choices"]; hidden: React.ReactNode }) => (
  <form action={pickAction} className="zusage" aria-label="Termin zusagen">
    {hidden}
    <p className="frage">Ein Tipp, und der Termin steht:</p>
    {choices.map(({ minutes, wishes }) => (
      <div key={minutes} className="je-dauer" data-minuten={minutes}>
        {wishes.map((w) => (
          <Fragment key={w.id}>
            <p className="wunsch">Kunde kann {formatRange(w.start, w.end)}</p>
            {w.starts.length ? (
              <div className="uhrzeiten">
                {w.starts.map((s) => (
                  <button
                    key={s.getTime()}
                    name="uhrzeit"
                    value={`${s.toISOString()}/${minutes}`}
                    aria-label={`${formatLocal(s)} fest zusagen (${DURATION_LABELS[minutes]})`}
                  >
                    {dayKey(s) === dayKey(w.start) ? formatTime(s) : formatLocal(s)}
                  </button>
                ))}
              </div>
            ) : (
              <p><small>Diese Dauer passt hier nicht (mehr) hinein.</small></p>
            )}
          </Fragment>
        ))}
      </div>
    ))}
  </form>
);

type Vorschlagen = { hidden: React.ReactNode; knopf: string };

/** Nächste freie Uhrzeiten des Handwerkers zum Ankreuzen. Je Dauer ein eigenes Formular: Abgeschickt wird nur, was sichtbar ist. */
export const UhrzeitenVorschlagen = ({ choices, hidden, knopf }: Vorschlagen & { choices: HandwerkerZeiten["choices"] }) =>
  choices.map(({ minutes, others }) => (
    <form key={minutes} action={proposeAction} className="je-dauer" data-minuten={minutes} aria-label="Andere Zeiten">
      {hidden}
      {others.length > 0 ? (
        <>
          <div className="uhrzeiten">
            {others.map((s) => (
              <label key={s.getTime()} className="kachel">
                <input type="checkbox" name="zeit" value={`${s.toISOString()}/${new Date(s.getTime() + minutes * 60_000).toISOString()}`} />
                <span>{formatLocal(s)}</span>
              </label>
            ))}
          </div>
          <button className="primary">{knopf}</button>
        </>
      ) : (
        <p><small>Für diese Dauer ist in den nächsten 3 Wochen nichts frei.</small></p>
      )}
    </form>
  ));

/** Weitere Halbtage des Kunden. */
export const HalbtageVorschlagen = ({ halves, hidden, knopf }: Vorschlagen & { halves: FreeHalf[] }) => (
  <form action={proposeAction} aria-label="Andere Zeiten">
    {hidden}
    <HalbtagWahl halves={halves} />
    <button className="primary">{knopf}</button>
  </form>
);

/** Beginn und Ende von Hand – für alles, was man auf der Karte nicht antippen kann. */
export const EigeneZeitFelder = () => (
  <div className="felder">
    <label className="feld">von<input type="datetime-local" name="start" required /></label>
    <label className="feld">bis<input type="datetime-local" name="end" required /></label>
  </div>
);
