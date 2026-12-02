import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { and, eq, exists, isNull, ne, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { z } from "zod";
import { sign, verify } from "./accounts";
import type { Ctx } from "./context";
import { requests, users } from "./db/schema";
import { UserError } from "./errors";
import { HOUR } from "./ratelimit";
import type { User } from "./requests";

// Handynummer per SMS-Code bestätigen – stateless wie die Login-Links: Die Code-Anfrage liefert ein signiertes Token
// (uid, Nummer-Hash, Code-Hash, 10 Min.), das mit dem Code zurückkommt. Gespeichert wird nur der HMAC-Hash der Nummer.

export const PHONE_REQUIRED =
  "Notfall- und kurzfristige Anfragen gehen nur mit bestätigter Handynummer – bitte im Profil (/profil) bestätigen";
const CODE_TTL = 10 * 60_000;
/** UI: Cookie, in dem das Token bis zur Code-Eingabe wartet (enthält nur Hashes). */
export const PHONE_COOKIE = "phone-code";
type Pending = { uid: number; hash: string; hint: string; code: string };

/** Trennzeichen raus, „(0)“ nur nach der Landesvorwahl; 00 → +, führende 0 bzw. +490 → +49. */
function normalize(s: string) {
  const t = s.replace(/[\s\-./]/g, "").replace(/^(\+|00)(\d{1,3})\(0\)/, "$1$2");
  if (t.includes("(0)")) return t; // an anderer Stelle: ungültig
  return t.replace(/[()]/g, "").replace(/^00/, "+").replace(/^0/, "+49").replace(/^\+490/, "+49");
}

/** Danach nur noch +<8–15 Ziffern>. */
export const Phone = z
  .string("Handynummer fehlt")
  .transform(normalize)
  .pipe(z.string().regex(/^\+\d{8,15}$/, "Ungültige Handynummer"));

const hmac = (secret: string, s: string) => createHmac("sha256", secret).update(s).digest("base64url");
/** Nicht umkehrbar ohne Server-Secret; gleiche Nummer → gleicher Hash (daran hängen die Bewertungen). */
export const phoneHash = (ctx: Ctx, phone: string) => hmac(ctx.phoneSecret, `phone:${phone}`);
const codeHash = (ctx: Ctx, p: Omit<Pending, "code">, code: string) => hmac(ctx.secret, `code:${p.uid}:${p.hash}:${code}`);

const forbidden = () => new UserError("Nicht erlaubt");
function activeCustomer(user: User) {
  if (user.role !== "kunde" || user.deletedAt) throw forbidden();
}

/** Liegt die Nummer bei einem anderen AKTIVEN Konto? (Gelöschte Konten geben ihre Nummer frei – die Bewertungen bleiben dran.) */
const otherActive = (ctx: Ctx, user: User, hash: string) => {
  const other = alias(users, "other");
  return ctx.db.select({ id: other.id }).from(other).where(and(eq(other.phoneHash, hash), isNull(other.deletedAt), ne(other.id, user.id)));
};
const taken = () => new UserError("Diese Nummer ist bereits bei einem anderen Konto hinterlegt");

/** Schickt einen 6-stelligen Code per SMS und liefert das Token für die Bestätigung. Max. 3 Codes pro Nutzer und Nummer/Stunde. */
export async function requestPhoneCode(ctx: Ctx, user: User, phone: unknown) {
  activeCustomer(user);
  const number = Phone.parse(phone);
  const p = { uid: user.id, hash: phoneHash(ctx, number), hint: number.slice(-2) };
  ctx.limit(`phone-code:${user.id}`, 3, HOUR); // vor der Prüfung: sonst ließe sich unbegrenzt abfragen, welche Nummern vergeben sind
  if ((await otherActive(ctx, user, p.hash)).length) throw taken();
  ctx.limit(`phone-code:${p.hash}`, 3, HOUR); // auch über mehrere Konten keine SMS-Flut an eine Nummer
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  await ctx.sms(number, `Dein Bestätigungscode für Handwerkertermine: ${code} (10 Min. gültig)`);
  return sign("phone", { ...p, code: codeHash(ctx, p, code) }, ctx.secret, CODE_TTL);
}

/** Offene Code-Anfrage dieses Nutzers (für die Anzeige) oder null. */
export function pendingPhone(ctx: Ctx, user: User, token: string) {
  const p = verify<Pending>(token, "phone", ctx.secret);
  return p?.uid === user.id ? { hint: p.hint } : null;
}

/** Prüft den Code (max. 5 Versuche pro Nutzer/Stunde) und hinterlegt die Nummer als Hash + letzte 2 Ziffern. */
export async function confirmPhone(ctx: Ctx, user: User, input: unknown) {
  activeCustomer(user);
  const { token, code } = z.object({ token: z.string(), code: z.string().trim() }).parse(input);
  ctx.limit(`phone-check:${user.id}`, 5, HOUR);
  const p = verify<Pending>(token, "phone", ctx.secret);
  if (!p || p.uid !== user.id) throw new UserError("Code abgelaufen – bitte neu anfordern");
  const expected = Buffer.from(codeHash(ctx, p, code)), actual = Buffer.from(p.code);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new UserError("Falscher Code");
  // bedingt = atomar: nicht, falls das Konto inzwischen gelöscht ist oder ein anderes aktives die Nummer bestätigt hat
  // (Unique-Index als Netz)
  const self = ctx.db.select({ id: users.id }).from(users).where(and(eq(users.id, user.id), isNull(users.deletedAt)));
  const free = notExists(otherActive(ctx, user, p.hash));
  const [, [row]] = await ctx.db.batch([
    // Anfragen von vor der ersten Bestätigung hängen ab jetzt an der Nummer – sonst nähme ein Nummernwechsel sie mit
    ctx.db
      .update(requests)
      .set({ customerPhoneHash: sql`coalesce((select ${users.phoneHash} from ${users} where ${users.id} = ${user.id}), ${p.hash})` })
      .where(and(eq(requests.customerId, user.id), isNull(requests.customerPhoneHash), exists(self), free)),
    ctx.db.update(users).set({ phoneHash: p.hash, phoneHint: p.hint }).where(and(eq(users.id, user.id), isNull(users.deletedAt), free)).returning(),
  ]);
  if (!row) throw (await self).length ? taken() : forbidden();
  return row;
}
