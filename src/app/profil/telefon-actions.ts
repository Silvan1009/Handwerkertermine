"use server";
import { cookies } from "next/headers";
import { currentUser } from "../../auth";
import { ctx } from "../../context";
import { PHONE_COOKIE, confirmPhone, requestPhoneCode } from "../../phone";
import { back, run } from "../run";

/** Zurück ins Profil oder zur Anfrage, aus der heraus bestätigt wird – nur eine Zahl, nie ein frei wählbares Ziel. */
const ziel = (form: FormData) => {
  const an = String(form.get("an") ?? "");
  return /^\d{1,15}$/.test(an) ? `/anfrage?an=${an}` : "/profil";
};

export async function requestPhoneCodeAction(form: FormData) {
  const user = await currentUser();
  if (!user) return back();
  await run(async () => {
    const token = await requestPhoneCode(ctx, user, form.get("phone"));
    (await cookies()).set(PHONE_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 600 });
  }, "Code per SMS gesendet", ziel(form));
}

export async function confirmPhoneAction(form: FormData) {
  const user = await currentUser();
  if (!user) return back();
  await run(async () => {
    const jar = await cookies();
    await confirmPhone(ctx, user, { token: jar.get(PHONE_COOKIE)?.value ?? "", code: form.get("code") });
    jar.delete(PHONE_COOKIE);
  }, "Handynummer bestätigt", ziel(form));
}
