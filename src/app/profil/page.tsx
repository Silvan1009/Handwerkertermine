import { redirect } from "next/navigation";
import { openFlash } from "../../accounts";
import { currentUser } from "../../auth";
import { ctx } from "../../context";
import { countMyTurn } from "../../requests";
import { standingOf } from "../../urgency";
import { Bilanz, Flash, Nav } from "../ui";
import { profileAction } from "./actions";
import { LoeschenSection } from "./loeschen";
import { TelefonSection } from "./telefon";

export const dynamic = "force-dynamic";

export default async function Profil({ searchParams }: { searchParams: Promise<{ flash?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/");
  const params = await searchParams;
  const turns = await countMyTurn(ctx, user);
  const f = params.flash ? openFlash(ctx, params.flash) : null; // nur von uns signierte Meldungen anzeigen
  const isCraftsman = user.role === "handwerker";

  return (
    <>
      <Nav user={user} path="/profil" turns={turns} />
      <p><a href="/">‹ Zur Startseite</a></p>
      <h2>👤 Profil</h2>
      <Flash f={f} />
      <p>
        E-Mail: <b>{user.email}</b> · Rolle: <b>{isCraftsman ? "Handwerker" : "Kunde"}</b>
        <br />
        <small>E-Mail und Rolle können nicht geändert werden.</small>
      </p>
      {!isCraftsman && <Bilanz standing={await standingOf(ctx, user.id)} titel="Deine Dringlichkeitsangaben" />}
      <div className="split">
      <form action={profileAction} aria-label="Profil" className="card">
        <label className="feld">Name / Firma<input name="name" defaultValue={user.name} required maxLength={100} /></label>
        {isCraftsman && (
          <label className="feld">Gewerk<input name="trade" defaultValue={user.trade ?? ""} required maxLength={100} /></label>
        )}
        <label className="feld">PLZ{!isCraftsman && " (optional)"}<input name="plz" defaultValue={user.plz ?? ""} inputMode="numeric" maxLength={5} placeholder="z. B. 80331" /></label>
        <label className="feld">Ort{!isCraftsman && " (optional)"}<input name="ort" defaultValue={user.ort ?? ""} maxLength={100} /></label>
        <button className="primary">Speichern</button>
      </form>
      <div>
        <TelefonSection user={user} />
        <LoeschenSection user={user} />
      </div>
      </div>
    </>
  );
}
