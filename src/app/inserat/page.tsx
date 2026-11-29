import { redirect } from "next/navigation";
import { openFlash } from "../../accounts";
import { currentUser } from "../../auth";
import { CATEGORY_LABELS, LEVEL_LABELS } from "../../availability";
import { ctx } from "../../context";
import { CATEGORIES, LEVELS } from "../../db/schema";
import { KIND_LABELS, PRICE_KINDS } from "../../pricing";
import { Flash, Nav } from "../ui";
import { availabilityAction, pricingAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function Inserat({ searchParams }: { searchParams: Promise<{ flash?: string }> }) {
  const user = await currentUser();
  if (!user || user.role !== "handwerker") redirect("/");
  const params = await searchParams;
  const f = params.flash ? openFlash(ctx, params.flash) : null; // nur von uns signierte Meldungen anzeigen

  return (
    <>
      <Nav user={user} path="/inserat" />
      <Flash f={f} />
      <div className="split">
        <form action={availabilityAction} aria-label="Verfügbarkeit" className="card">
          <h2>Mein Inserat: Verfügbarkeit</h2>
          {CATEGORIES.map((k) => (
            <label key={k} className="feld">
              {CATEGORY_LABELS[k]}
              <select name={k} defaultValue={user[k] ?? ""}>
                <option value="">keine Angabe</option>
                {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABELS[l]}</option>)}
              </select>
            </label>
          ))}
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
