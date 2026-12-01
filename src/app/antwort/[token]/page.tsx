import type { Metadata } from "next";
import { openFlash } from "../../../accounts";
import { ctx } from "../../../context";
import { getRequest, openAnswer } from "../../../requests";
import { cardTimes } from "../../../slots";
import { AnfrageKarte } from "../../anfrage-karte";
import { DevMailboxLink, Flash, LoginForm } from "../../ui";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Anfrage beantworten – Handwerkertermine", robots: { index: false, follow: false } };

/** Antworten direkt aus der Mail, ohne Anmeldung. Das Öffnen ändert nichts (Link-Vorschauen!) – erst ein Knopf löst etwas aus. */
export default async function Antwort({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ flash?: string }> }) {
  const token = decodeURIComponent((await params).token);
  const { flash } = await searchParams;
  const f = flash ? openFlash(ctx, flash) : null; // nur von uns signierte Meldungen anzeigen
  const access = await openAnswer(ctx, token);
  if (!access)
    return (
      <>
        <Flash f={{ kind: "error", text: "Dieser Link ist ungültig oder abgelaufen. Melde dich an, um die Anfrage zu sehen." }} />
        <DevMailboxLink />
        <LoginForm />
      </>
    );
  const { user, requestId } = access;
  const r = await getRequest(ctx, user, requestId);
  const times = await cardTimes(ctx, user, [r]);
  return (
    <>
      <Flash f={f} />
      <p>Du antwortest als <b>{user.name}</b>. Mit diesem Link geht nur der Termin dieser Anfrage. <a href="/">Alles andere in der App</a></p>
      <AnfrageKarte r={r} user={user} times={times.get(r.id)} answerKey={token} />
    </>
  );
}
