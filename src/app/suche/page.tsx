import { redirect } from "next/navigation";
import { currentUser } from "../../auth";
import { findCraftsmen, listTrades } from "../../availability";
import { ctx } from "../../context";
import { countMyTurn } from "../../requests";
import { Nav, Pager, freeFrom, pageNo } from "../ui";

export const dynamic = "force-dynamic";

type Params = { gewerk?: string; ort?: string; notfall?: string; seite?: string };

/** Handwerker suchen – wer am frühesten frei ist, steht oben. */
export default async function Suche({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await currentUser();
  if (!user || user.role !== "kunde") redirect("/");
  const params = await searchParams;
  const gewerk = params.gewerk?.trim() ?? "";
  const ort = params.ort?.trim() ?? user.plz?.slice(0, 2) ?? ""; // zuerst die eigene Region; ein geleertes Feld bleibt leer
  const notfall = params.notfall === "1";
  const page = pageNo(params.seite);
  const [found, trades, turns] = await Promise.all([
    findCraftsmen(ctx, { notfall, trade: gewerk, place: ort }, page), listTrades(ctx), countMyTurn(ctx, user),
  ]);
  const href = (seite: number) => `/suche?${new URLSearchParams({ gewerk, ort, ...(notfall && { notfall: "1" }), seite: `${seite}` })}`;

  return (
    <>
      <Nav user={user} path="/suche" turns={turns} />
      <form className="card" aria-label="Handwerker suchen">
        <h2>Handwerker suchen</h2>
        <div className="felder">
          <label className="feld">Gewerk<input name="gewerk" list="gewerke" defaultValue={gewerk} placeholder="z. B. Sanitär" /></label>
          <datalist id="gewerke">{trades.map((t) => <option key={t} value={t} />)}</datalist>
          <label className="feld">PLZ oder Ort<input name="ort" defaultValue={ort} placeholder="z. B. 80 oder München" /></label>
          <label className="kachel"><input type="checkbox" name="notfall" value="1" defaultChecked={notfall} /><span>🚨 nimmt Notfälle an</span></label>
          <button>Suchen</button>
        </div>
      </form>

      {found.length === 0 && (
        <p>Kein passender Handwerker gefunden.{ort && <> <a href={`/suche?${new URLSearchParams({ gewerk, ort: "", ...(notfall && { notfall: "1" }) })}`}>Überall suchen</a></>}</p>
      )}
      {found.map((c) => (
        <article key={c.id} className="card treffer">
          <div>
            <h3>{c.name}</h3>
            <p><small>{[c.trade, [c.plz, c.ort].filter(Boolean).join(" "), c.notfall && "🚨 nimmt Notfälle an"].filter(Boolean).join(" · ")}</small></p>
            <p><b>{freeFrom(c.nextFree)}</b></p>
          </div>
          <a className="knopf primary" href={`/anfrage?an=${c.id}${notfall ? "&notfall=1" : ""}`} aria-label={`Anfragen: ${c.name}`}>Anfragen</a>
        </article>
      ))}
      <Pager page={page} more={found.more} href={href} />
    </>
  );
}
