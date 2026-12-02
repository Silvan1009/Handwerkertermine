"use server";
import { redirect } from "next/navigation";
import { redeem, sealFlash } from "../../accounts";
import { startSession } from "../../auth";
import { ctx } from "../../context";

export async function redeemAction(form: FormData) {
  const user = await redeem(ctx, String(form.get("token")));
  if (!user) redirect(`/?flash=${sealFlash(ctx, { kind: "error", text: "Login-Link ungültig oder abgelaufen" })}`);
  await startSession(user);
  redirect("/");
}
