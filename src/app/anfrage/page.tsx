import { redirect } from "next/navigation";
import { openFlash } from "../../accounts";
import { currentUser } from "../../auth";
import { CATEGORY_LABELS, findCraftsman } from "../../availability";
import { ctx } from "../../context";
import { CATEGORIES } from "../../db/schema";
import { countMyTurn } from "../../requests";
import { freeHalves, upcoming } from "../../slots";
import { dayKey } from "../../time";
import { LOCK_HINT, RESTRICTED, standingOf } from "../../urgency";
import { createRequestAction } from "../actions";
import { ladeEntwurf } from "../entwurf";
import { ImagePicker } from "../image-picker";
import { TelefonSection } from "../profil/telefon";
import { Flash, Nav } from "../ui";
import { EigeneZeitWahl, HalbtagWahl } from "../zeitwahl";

export const dynamic = "force-dynamic";

/** Neue Anfrage an einen Handwerker. Die Dringlichkeit ergibt sich aus den angetippten Zeiten (Anzeige: globals.css). */
export default async function Anfrage({ searchParams }: { searchParams: Promise<{ an?: string; notfall?: string; flash?: string }> }) {
  const user = await currentUser();
  if (!user || user.role !== "kunde") redirect("/");
  const params = await searchParams;
  const craftsman = await findCraftsman(ctx, Number(params.an) || 0);
  if (!craftsman) redirect("/suche");
  const now = new Date();
  const [calendars, { locked }, turns] = await Promise.all([
    upcoming(ctx, [craftsman], now), standingOf(ctx, user.id, now), countMyTurn(ctx, user),
  ]);
  const f = params.flash ? openFlash(ctx, params.flash) : null; // nur von uns signierte Meldungen anzeigen
  const entwurf = ladeEntwurf(user.id, craftsman.id); // nach einem Fehler: Eingaben wiederherstellen

  return (
    <>
      <Nav user={user} turns={turns} />
      <p><a href="/suche">‹ Zur Suche</a></p>
      <h2>Anfrage an {craftsman.name}</h2>
      <Flash f={f} />
      {/* Über dem Formular: So geht beim Bestätigen nichts verloren, was schon eingetippt ist. */}
      {!user.phoneHash && <TelefonSection user={user} zurueck={craftsman.id} />}

      {/* key: nach einem Fehler neu aufbauen, damit die Vorgaben aus dem Entwurf gelten */}
      <form key={params.flash} action={createRequestAction} className="card neue-anfrage" data-gesperrt={locked || !user.phoneHash ? "" : undefined} aria-label="Neue Anfrage">
        <input type="hidden" name="heute" value={dayKey(now)} />
        <input type="hidden" name="craftsmanId" value={craftsman.id} />
        <label className="feld">Was ist zu tun?<textarea name="description" required maxLength={2000} defaultValue={entwurf?.description} /></label>
        <label className="feld">📷 Fotos (optional, max. 5)<ImagePicker /></label>
        {craftsman.notfall && (
          <label className="kachel">
            <input type="checkbox" name="notfall" defaultChecked={entwurf ? entwurf.notfall : params.notfall === "1"} />
            <span>🚨 Notfall: in den nächsten 24 Stunden, egal wann</span>
          </label>
        )}
        <div className="wunschzeiten">
          <h3>Wann passt es dir?</h3>
          <p><small>Tippe gern mehrere Zeiten an. {craftsman.name} kann eine davon direkt fest zusagen.</small></p>
          <HalbtagWahl halves={freeHalves(calendars.get(craftsman.id)!, now)} zeiten={entwurf?.zeiten} />
          <EigeneZeitWahl now={now} entwurf={entwurf} />
        </div>

        {/* Genau eine dieser Zeilen ist sichtbar. Maßgeblich ist, was der Server berechnet (urgencyOf). */}
        <div role="status" className="dringlichkeit">
          <p data-wenn="nichts">Tippe mindestens eine Zeit an.</p>
          {CATEGORIES.map((c) => (
            <p key={c} data-wenn={c}>
              Geht raus als: <b>{CATEGORY_LABELS[c]}</b>
              {c === "kurzfristig" && ". Hat es mehr Zeit? Tippe auch spätere Zeiten an."}
              {RESTRICTED.includes(c) && (locked ? (
                <><br />⛔ {LOCK_HINT}</>
              ) : !user.phoneHash && (
                <><br />📱 Dafür brauchst du eine bestätigte Handynummer: <a href="#handynummer">oben bestätigen</a>
                  {c === "kurzfristig" && " oder spätere Zeiten antippen"}.</>
              ))}
            </p>
          ))}
        </div>
        <button className="primary">Anfrage senden</button>
      </form>
    </>
  );
}
