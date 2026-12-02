import { redirect } from "next/navigation";
import { redeem, sealFlash } from "../../accounts";
import { ctx } from "../../context";
import { redeemAction } from "./actions";

export const dynamic = "force-dynamic";

/** Das Öffnen meldet niemanden an (Mail-Scanner, untergeschobene Links) – erst der Knopf. */
export default async function Login({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = String((await searchParams).token ?? "");
  const user = await redeem(ctx, token);
  if (!user) redirect(`/?flash=${sealFlash(ctx, { kind: "error", text: "Login-Link ungültig oder abgelaufen" })}`);
  return (
    <form action={redeemAction} className="card schmal">
      <h2>Anmeldung bestätigen</h2>
      <p><b>{user.name}</b><br />{user.email}</p>
      <input type="hidden" name="token" value={token} />
      <button className="primary">Jetzt anmelden</button>
    </form>
  );
}
