import { redirect } from "next/navigation";
import { openFlash, openRegistration, sealFlash } from "../../accounts";
import { ctx } from "../../context";
import { registerAction } from "../actions";
import { Flash } from "../ui";

export const dynamic = "force-dynamic";

/** Letzter Schritt der Registrierung. Das Konto entsteht erst beim Absenden. */
export default async function Willkommen({ searchParams }: { searchParams: Promise<{ token?: string; flash?: string }> }) {
  const { token = "", flash } = await searchParams;
  const reg = await openRegistration(ctx, token);
  if (!reg) redirect(`/?flash=${sealFlash(ctx, { kind: "error", text: "Link ungültig oder abgelaufen – bitte neu anfordern" })}`);
  if (reg.user) redirect(`/login?token=${encodeURIComponent(token)}`); // Konto gibt es inzwischen: einfach anmelden
  return (
    <>
      <Flash f={flash ? openFlash(ctx, flash) : null} />
      <form action={registerAction} className="card schmal register" aria-label="Konto anlegen">
        <h2>Willkommen! Nur noch kurz zu dir</h2>
        <p>E-Mail: <b>{reg.email}</b></p>
        <input type="hidden" name="token" value={token} />
        <label className="feld">
          Was möchtest du?
          <select name="role">
            <option value="kunde">Ich suche einen Handwerker</option>
            <option value="handwerker">Ich bin Handwerker</option>
          </select>
        </label>
        <label className="feld">Name / Firma<input name="name" autoComplete="name" required maxLength={100} /></label>
        <label className="feld nur-handwerker">Gewerk<input name="trade" maxLength={100} placeholder="z. B. Sanitär" /></label>
        <label className="feld">
          PLZ (optional, für die Suche in deiner Region)
          <input name="plz" inputMode="numeric" autoComplete="postal-code" maxLength={5} pattern="\d{5}" placeholder="z. B. 80331" />
        </label>
        <button className="primary">Los geht’s</button>
      </form>
    </>
  );
}
