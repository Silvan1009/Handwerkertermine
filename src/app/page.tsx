import { openFlash } from "../accounts";
import { currentUser } from "../auth";
import { ctx } from "../context";
import { CATEGORY_LABELS, LEVEL_LABELS, findCraftsmen } from "../availability";
import { CATEGORIES, RATINGS, type Category } from "../db/schema";
import { canCancel, listRequests, statusOf, turnOf } from "../requests";
import { APPEALABLE, LOCK_HINT, RATING_ICONS, RATING_LABELS, RESTRICTED, appealDeadline, standingsOf } from "../urgency";
import { formatLocal as time } from "../time";
import { devMailboxEnabled } from "../mail";
import { formatConditions, type Condition } from "../pricing";
import * as a from "./actions";
import { ImagePicker } from "./image-picker";
import { Flash, Nav } from "./ui";

export const dynamic = "force-dynamic";

/** In der Buchung geltende Rabatte/Aufschläge – Abrechnung erfolgt außerhalb der App. */
const Conditions = ({ conditions }: { conditions: Condition[] }) =>
  conditions.length > 0 && <p>💶 Konditionen dieser Buchung: {formatConditions(conditions)}</p>;
/** Blättern – nur sichtbar, wenn es mehr als eine Seite gibt. */
const Pager = ({ page, more, href }: { page: number; more: boolean; href: (page: number) => string }) =>
  (page > 1 || more) && (
    <p className="pager">
      {page > 1 && <a href={href(page - 1)}>‹ Zurück</a>} <span>Seite {page}</span> {more && <a href={href(page + 1)}>Weiter ›</a>}
    </p>
  );
const pageNo = (s?: string) => Math.min(Math.max(1, parseInt(s ?? "") || 1), 10_000);

/** Vorschlag bzw. Gegenvorschlag. `titel` entfällt, wenn schon die aufklappbare Zeile darüber benennt, worum es geht. */
const ProposeForm = ({ requestId, titel, primary }: { requestId: number; titel?: string; primary: boolean }) => (
  <form action={a.proposeAction}>
    <input type="hidden" name="requestId" value={requestId} />
    <label className="feld">
      {titel}
      <select name="kind" aria-label={titel ? undefined : "Art des Vorschlags"}>
        <option value="termin">Fester Termin</option>
        <option value="zeitfenster">Zeitfenster</option>
      </select>
    </label>
    <div className="felder">
      <label className="feld">von<input type="datetime-local" name="start" required /></label>
      <label className="feld">bis<input type="datetime-local" name="end" required /></label>
    </div>
    <button className={primary ? "primary" : undefined}>Vorschlagen</button>
  </form>
);

export default async function Home({ searchParams }: { searchParams: Promise<Record<"flash" | "dringlichkeit" | "gewerk" | "ort" | "hseite" | "aseite", string | undefined>> }) {
  const user = await currentUser();
  const params = await searchParams;
  const f = params.flash ? openFlash(ctx, params.flash) : null; // nur von uns signierte Meldungen anzeigen
  const dringlichkeit = params.dringlichkeit;
  const urgency = CATEGORIES.find((c) => c === dringlichkeit) as Category | undefined;
  const search = { dringlichkeit: urgency ?? "", gewerk: params.gewerk?.trim() ?? "", ort: params.ort?.trim() ?? "" };
  const hseite = pageNo(params.hseite), aseite = pageNo(params.aseite);
  /** Link zu einer anderen Seite: Filter und die Seite der jeweils anderen Liste bleiben erhalten. */
  const href = (change: { hseite?: number; aseite?: number }) =>
    "/?" + new URLSearchParams(Object.entries({ ...search, hseite, aseite, ...change }).filter(([, v]) => v && v !== 1).map(([k, v]) => [k, `${v}`]));
  const flash = (
    <>
      <Flash f={f} ok="✉️" />
      {devMailboxEnabled && <p><a href="/postfach">📬 Test-Postfach öffnen</a> (Login-Links & Benachrichtigungen)</p>}
    </>
  );

  if (!user) {
    return (
      <>
        {flash}
        <div className="split">
          <form action={a.loginAction} className="card">
            <h2>Anmelden</h2>
            <label className="feld">E-Mail<input name="email" type="email" autoComplete="email" required /></label>
            <button className="primary">Login-Link senden</button>
          </form>
          <form action={a.registerAction} className="card register">
            <h2>Registrieren</h2>
            <label className="feld">Name / Firma<input name="name" required /></label>
            <label className="feld">E-Mail<input name="email" type="email" autoComplete="email" required /></label>
            <label className="feld">
              Rolle
              <select name="role">
                <option value="kunde">Ich suche einen Handwerker</option>
                <option value="handwerker">Ich bin Handwerker</option>
              </select>
            </label>
            <label className="feld nur-handwerker">Gewerk (nur Handwerker)<input name="trade" /></label>
            <button>Registrieren</button>
          </form>
        </div>
      </>
    );
  }

  const isKunde = user.role === "kunde";
  const list = await listRequests(ctx, user, aseite);
  const craftsmen = isKunde ? await findCraftsmen(ctx, { urgency, trade: search.gewerk, place: search.ort }, hseite) : undefined;
  // Kunde: eigenes Profil; Handwerker: Zuverlässigkeit jedes anfragenden Kunden
  const standings = await standingsOf(ctx, [...new Set(isKunde ? [user.id] : list.map((r) => r.customerId))]);
  const standingText = (id: number) => {
    const s = standings.get(id)!;
    const count = (r: (typeof RATINGS)[number]) => s.ratings.filter((x) => x === r).length;
    return `${RATINGS.map((r) => `${RATING_ICONS[r]} ${count(r)}`).join(" · ")} · Score ${s.score}${s.locked ? " ⛔" : ""}`;
  };
  const myStanding = isKunde ? standings.get(user.id)! : undefined;

  return (
    <>
      <Nav user={user} path="/" />
      <div className="who">
        <span>Angemeldet als <b>{user.name}</b></span>
        <form action={a.logoutAction}><button className="kompakt">Abmelden</button></form>
      </div>
      {flash}

      {myStanding && (
        <p>
          Deine Dringlichkeits-Einschätzungen: {standingText(user.id)}
          {myStanding.locked && (
            <><br />⛔ {LOCK_HINT}</>
          )}
        </p>
      )}

      {isKunde && (
        <form className="card">
          <h2>Handwerker suchen</h2>
          <div className="felder">
            <label className="feld">
              Dringlichkeit
              <select name="dringlichkeit" defaultValue={urgency ?? ""}>
                <option value="">alle</option>
                {CATEGORIES.map((k) => <option key={k} value={k}>{CATEGORY_LABELS[k]}</option>)}
              </select>
            </label>
            <label className="feld">Gewerk<input name="gewerk" defaultValue={search.gewerk} placeholder="z. B. Sanitär" /></label>
            <label className="feld">PLZ oder Ort<input name="ort" defaultValue={search.ort} placeholder="z. B. 80 oder München" /></label>
            <button>Suchen</button>
          </div>
        </form>
      )}

      {craftsmen && (
        <form action={a.createRequestAction} className="card">
          <h2>Neue Anfrage</h2>
          {craftsmen.length === 0 && <p>Kein passender Handwerker gefunden.</p>}
          <div className="scroll">
            <table className="handwerker">
              <thead>
                <tr>
                  <th /><th>Handwerker</th><th>PLZ / Ort</th>
                  {CATEGORIES.map((k) => <th key={k}>{CATEGORY_LABELS[k]}</th>)}
                </tr>
              </thead>
              <tbody>
                {craftsmen.map((c) => (
                  <tr key={c.id}>
                    <td><input type="radio" name="craftsmanId" value={c.id} id={`c${c.id}`} required /></td>
                    <td><label htmlFor={`c${c.id}`}>{c.name}<br /><small>{c.trade}</small></label></td>
                    <td data-label="PLZ / Ort">{[c.plz, c.ort].filter(Boolean).join(" ") || "–"}</td>
                    {CATEGORIES.map((k) => <td key={k} data-label={CATEGORY_LABELS[k]}>{c[k] ? LEVEL_LABELS[c[k]] : "–"}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={hseite} more={craftsmen.more} href={(p) => href({ hseite: p })} />
          <label className="feld">Was ist zu tun?<textarea name="description" required /></label>
          <label className="feld">📷 Fotos (optional, max. 5)<ImagePicker /></label>
          <div className="feld">
            <label htmlFor="urgency">Wie dringend ist es wirklich?</label>
            <select id="urgency" name="urgency" defaultValue={urgency ?? ""} required>
              <option value="" disabled>bitte wählen</option>
              {CATEGORIES.map((k) => (
                <option key={k} value={k} disabled={myStanding?.locked && RESTRICTED.includes(k)}>{CATEGORY_LABELS[k]}</option>
              ))}
            </select>
          </div>
          {!user.phoneHash && <p><small>📱 Notfall und kurzfristig nur mit bestätigter Handynummer – <a href="/profil">im Profil bestätigen</a></small></p>}
          <button className="primary">Anfrage senden</button>
        </form>
      )}

      <h2 id="anfragen">{isKunde ? "Meine Anfragen" : "Eingegangene Anfragen"}</h2>
      {!isKunde && list.length === 0 && (
        <p>Noch keine Anfragen. Kunden finden dich über dein Inserat: <a href="/inserat">Inserat prüfen</a></p>
      )}
      {list.map((r) => {
        const open = !r.chosenOptionId && !r.cancelledAt;
        const fromOther = r.options.some((o) => !o.rejected && o.proposedById !== user.id);
        const turn = turnOf(r, user.id);
        // Offen steht das Formular nur, wenn ein Vorschlag fehlt und man ihn selbst machen muss
        const vorschlagFehlt = turn === "du" && r.options.every((o) => o.rejected);
        const other = isKunde ? "Handwerker" : "Kunde";
        return (
          <article key={r.id} className="card">
            {turn && <p className={`turn ${turn}`}>Termin: {turn === "du" ? "du bist" : `${other} ist`} dran</p>}
            <div className="split">
              <div>
                <p className="titel">
                  <b>{isKunde ? r.craftsman.name : r.customer.name}</b> · {statusOf(r)} · {CATEGORY_LABELS[r.urgency]}
                  {r.urgencyRating && (
                    <> · Einschätzung bewertet:{" "}
                      {r.appeal === "zurueckgenommen" ? <s>{RATING_LABELS[r.urgencyRating]}</s> : RATING_LABELS[r.urgencyRating]}
                    </>
                  )}
                </p>
                {!isKunde && <p><small>Kunde bisher: {standingText(r.customerId)}</small></p>}
                <p className="beschreibung">{r.description}</p>
                {r.images.length > 0 && (
                  <p className="fotos">
                    {r.images.map((img) => (
                      <a key={img.id} href={`/bild/${img.id}`}>
                        <img src={`/bild/${img.id}`} alt="Foto zur Anfrage" />
                      </a>
                    ))}
                  </p>
                )}
                <Conditions conditions={r.conditions} />
              </div>
              <div>
                <ul className="termine">
                  {r.options.map((o) => (
                    <li key={o.id} className={o.rejected ? "abgelehnt" : o.id === r.chosenOptionId ? "gewaehlt" : undefined}>
                      <span>
                        {o.kind === "termin" ? "Termin" : "Zeitfenster"} {time(o.start)} – {time(o.end)}
                        <small> (von {o.proposedById === user.id ? "dir" : other})</small>{" "}
                        {o.id === r.chosenOptionId && "✅"}
                      </span>
                      {open && !o.rejected && o.proposedById !== user.id && (
                        <form action={a.chooseAction}>
                          <button name="optionId" value={o.id} className="primary">Annehmen</button>
                        </form>
                      )}
                    </li>
                  ))}
                </ul>
                {open && fromOther && (
                  <form action={a.rejectAction} className="knoepfe">
                    <button name="requestId" value={r.id}>Alle Vorschläge ablehnen</button>
                  </form>
                )}
                {open && (vorschlagFehlt ? (
                  <ProposeForm requestId={r.id} titel={isKunde ? "Gegenvorschlag" : "Vorschlag"} primary />
                ) : (
                  <details>
                    <summary>{isKunde ? "Gegenvorschlag" : "Weiterer Vorschlag"}</summary>
                    <ProposeForm requestId={r.id} primary={!fromOther} />
                  </details>
                ))}
                {isKunde && !r.cancelledAt && (canCancel(r) ? (
                  <form action={a.cancelAction} className="knoepfe">
                    <button name="requestId" value={r.id} className="danger">Stornieren</button>
                  </form>
                ) : r.options.some((o) => o.id === r.chosenOptionId && o.start > new Date()) && (
                  <p><small>Stornierung nur bis 24 h vor dem Termin möglich</small></p>
                ))}
                {!isKunde && !r.urgencyRating && (
                  <form action={a.rateAction} className="knoepfe einspruch">
                    <input type="hidden" name="requestId" value={r.id} />
                    <span className="frage">War „{CATEGORY_LABELS[r.urgency]}“ passend?</span>
                    {RATINGS.map((x) => <button key={x} name="rating" value={x}>{RATING_LABELS[x]}</button>)}
                  </form>
                )}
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
                {isKunde && !r.appeal && r.urgencyRating && APPEALABLE.includes(r.urgencyRating) && (
                  <form action={a.appealAction} className="einspruch">
                    <input type="hidden" name="requestId" value={r.id} />
                    <label className="feld">
                      Nicht einverstanden?
                      <input name="reason" maxLength={500} required placeholder="Begründung" aria-label="Begründung für den Einspruch" />
                    </label>
                    <button>Einspruch einlegen</button>
                  </form>
                )}
              </div>
            </div>
          </article>
        );
      })}
      <Pager page={aseite} more={list.more} href={(p) => href({ aseite: p })} />
    </>
  );
}
