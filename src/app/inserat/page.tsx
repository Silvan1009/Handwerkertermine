import { redirect } from "next/navigation";
import { openFlash } from "../../accounts";
import { currentUser } from "../../auth";
import { ctx } from "../../context";
import { countMyTurn } from "../../requests";
import { KIND_LABELS, PRICE_KINDS } from "../../pricing";
import { firstFree, upcoming } from "../../slots";
import { Flash, Nav, freeFrom } from "../ui";
import { availabilityAction, pricingAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function Inserat({ searchParams }: { searchParams: Promise<{ flash?: string }> }) {
  const user = await currentUser();
  if (!user || user.role !== "handwerker") redirect("/");
  const params = await searchParams;
  const turns = await countMyTurn(ctx, user);
  const f = params.flash ? openFlash(ctx, params.flash) : null; // nur von uns signierte Meldungen anzeigen
  const now = new Date();
  const next = firstFree((await upcoming(ctx, [user], now)).get(user.id)!, now);

  return (
    <>
      <Nav user={user} path="/inserat" turns={turns} />
      <Flash f={f} />
      <div className="split">
        <form action={availabilityAction} aria-label="Verfügbarkeit" className="card">
          <h2>Mein Inserat: Verfügbarkeit</h2>
          <p>Kunden sehen gerade: <b>{freeFrom(next)}</b><br /><small>Das ergibt sich aus deinem <a href="/kalender">Kalender</a> – du musst nichts pflegen.</small></p>
          <label className="kachel">
            <input type="checkbox" name="notfall" defaultChecked={user.notfall} />
            <span>🚨 Ich nehme Notfälle an (innerhalb von 24 Stunden)</span>
          </label>
          <label className="feld">
            Höchstens so viele Termine (App + extern) pro Tag, leer = unbegrenzt
            <input type="number" name="maxPerDay" min={1} max={50} defaultValue={user.maxPerDay ?? ""} placeholder="unbegrenzt" aria-label="Termine pro Tag" />
          </label>
          <button className="primary">Speichern</button>
        </form>

        <form action={pricingAction} aria-label="Rabatte & Aufschläge" className="card">
          <h2>Mein Inserat: Rabatte & Aufschläge</h2>
          <small>
            Positiv = Aufschlag, negativ = Rabatt, leer = keine Regel. Die geltenden Regeln werden in der Buchung vermerkt.
          </small>
          {PRICE_KINDS.map((k) => {
            const r = user.pricing?.[k];
            return (
              <div key={k} className="feld">
                <label htmlFor={`${k}_value`}>{KIND_LABELS[k]}</label>
                <div className="regel">
                  <input
                    id={`${k}_value`}
                    name={`${k}_value`}
                    size={6}
                    placeholder={k === "app" || k === "erstkunde" ? "-10" : "+50"}
                    defaultValue={r ? (r.mode === "absolut" ? r.value / 100 : r.value) : ""}
                  />
                  <select name={`${k}_mode`} defaultValue={r?.mode ?? "prozent"} aria-label={`Einheit: ${KIND_LABELS[k]}`}>
                    <option value="prozent">%</option>
                    <option value="absolut">€</option>
                  </select>
                </div>
              </div>
            );
          })}
          <button className="primary">Speichern</button>
        </form>
      </div>
    </>
  );
}
