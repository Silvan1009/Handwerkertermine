import { openFlash } from "../accounts";
import { currentUser } from "../auth";
import { ctx } from "../context";
import { countMyTurn, listRequests } from "../requests";
import { cardTimes } from "../slots";
import { LOCK_HINT, standingsOf } from "../urgency";
import * as a from "./actions";
import { AnfrageKarte } from "./anfrage-karte";
import { DevMailboxLink, Flash, LoginForm, Nav, Pager, pageNo } from "./ui";

export const dynamic = "force-dynamic";

/** Startseite: die eigenen Anfragen – zuerst die, bei denen man dran ist. */
export default async function Home({ searchParams }: { searchParams: Promise<{ flash?: string; seite?: string }> }) {
  const user = await currentUser();
  const params = await searchParams;
  const f = params.flash ? openFlash(ctx, params.flash) : null; // nur von uns signierte Meldungen anzeigen

  if (!user)
    return (
      <>
        <Flash f={f} ok="✉️" />
        <DevMailboxLink />
        <LoginForm />
      </>
    );

  const isKunde = user.role === "kunde";
  const page = pageNo(params.seite);
  const [list, turns] = await Promise.all([listRequests(ctx, user, page), countMyTurn(ctx, user)]);
  const times = await cardTimes(ctx, user, list);
  // Kunde: eigene Sperre; Handwerker: Zuverlässigkeit jedes anfragenden Kunden
  const standings = await standingsOf(ctx, [...new Set(isKunde ? [user.id] : list.map((r) => r.customerId))]);

  return (
    <>
      <Nav user={user} path="/" turns={turns} />
      <div className="who">
        <span>Angemeldet als <b>{user.name}</b></span>
        <form action={a.logoutAction}><button className="kompakt">Abmelden</button></form>
      </div>
      <Flash f={f} />
      <DevMailboxLink />
      {isKunde && standings.get(user.id)!.locked && <p>⛔ {LOCK_HINT}</p>}
      {isKunde && <p><a href="/suche" className="knopf primary">Neue Anfrage</a></p>}

      <h2>{isKunde ? "Meine Anfragen" : "Eingegangene Anfragen"}</h2>
      {list.length === 0 && page === 1 && (isKunde ? (
        <p>Noch keine Anfragen. Such dir einen Handwerker und tippe an, wann es dir passt.</p>
      ) : (
        <p>Noch keine Anfragen. Kunden finden dich über dein Inserat: <a href="/inserat">Inserat prüfen</a></p>
      ))}
      {list.map((r) => (
        <AnfrageKarte key={r.id} r={r} user={user} times={times.get(r.id)} standing={isKunde ? undefined : standings.get(r.customerId)} />
      ))}
      <Pager page={page} more={list.more} href={(p) => `/?seite=${p}`} />
    </>
  );
}
