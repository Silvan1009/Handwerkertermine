import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Ctx } from "./context";
import { ROLES, users } from "./db/schema";
import { Line, Plz } from "./profile";
import { UserError } from "./errors";
import { HOUR } from "./ratelimit";

// Stateless, HMAC-signierte Tokens: `base64url(json).ablauf.signatur`. Keine Token-Tabelle nötig.
// Login-Links sind bis zum Ablauf mehrfach nutzbar – dafür zerstören Mail-Scanner (Link-Vorschau) sie nicht.
type Purpose = "login" | "register" | "session" | "flash" | "phone" | "antwort";
const hmac = (s: string, secret: string) => createHmac("sha256", secret).update(s).digest("base64url");

export function sign(purpose: Purpose, data: object, secret: string, ttlMs: number, now = Date.now()) {
  const body = `${Buffer.from(JSON.stringify({ ...data, p: purpose })).toString("base64url")}.${now + ttlMs}`;
  return `${body}.${hmac(body, secret)}`;
}

export function verify<T>(token: string, purpose: Purpose, secret: string, now = Date.now()): T | null {
  const [payload, exp, sig, ...rest] = token.split(".");
  if (!sig || rest.length) return null;
  const expected = Buffer.from(hmac(`${payload}.${exp}`, secret));
  const actual = Buffer.from(sig);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected) || !(Number(exp) >= now)) return null;
  const data = JSON.parse(Buffer.from(payload, "base64url").toString()); // signiert → stammt von uns
  return data.p === purpose ? data : null;
}

const Email = z.string().trim().toLowerCase().pipe(z.email("Ungültige E-Mail").max(254, "Ungültige E-Mail"));

const RegisterInput = z
  .object({
    token: z.string(),
    name: Line.min(1, "Name fehlt").max(100),
    role: z.enum(ROLES),
    trade: Line.max(100).optional(),
    plz: Plz,
  })
  .refine((u) => u.role === "kunde" || u.trade, "Gewerk fehlt")
  .transform((u) => ({ ...u, trade: u.role === "handwerker" ? u.trade! : null }));

const LINK_TTL = 15 * 60_000;
const SESSION_TTL = 30 * 24 * HOUR;
/** Max. 5 Links pro Adresse und Stunde – verhindert Mail-Bombing über das Formular. */
const limitLinks = (ctx: Ctx, email: string) => ctx.limit(`link:${email}`, 5, HOUR);
const findByEmail = (ctx: Ctx, email: string) => ctx.db.query.users.findFirst({ where: eq(users.email, email) });

/**
 * Ein Feld für Anmelden UND Registrieren: Bekannte Adressen bekommen einen Login-Link, unbekannte einen Link, mit dem sie
 * ihr Konto anlegen. Beides sieht im Browser gleich aus – das verrät nicht, wer registriert ist.
 */
export async function sendLink(ctx: Ctx, email: unknown) {
  const addr = Email.parse(email);
  limitLinks(ctx, addr);
  const user = await findByEmail(ctx, addr);
  if (user) {
    const token = sign("login", { uid: user.id, v: user.sessionVersion }, ctx.secret, LINK_TTL);
    await ctx.send(addr, "Dein Login-Link", `Hier anmelden (15 Min. gültig):\n${ctx.appUrl}/login?token=${token}`);
  } else {
    const token = sign("register", { email: addr }, ctx.secret, HOUR); // länger gültig: währenddessen wird das Formular ausgefüllt
    await ctx.send(addr, "Willkommen bei Handwerkertermine", `Hier Konto anlegen (1 Stunde gültig):\n${ctx.appUrl}/willkommen?token=${token}`);
  }
}

/**
 * Zu welcher Adresse gehört dieser Registrierungslink, und gibt es das Konto schon? null = ungültig oder abgelaufen.
 * Hat sich das Konto seither einmal abgemeldet, gilt der Link nicht mehr.
 */
export async function openRegistration(ctx: Ctx, token: string) {
  const reg = verify<{ email: string }>(token, "register", ctx.secret);
  if (!reg) return null;
  const user = await findByEmail(ctx, reg.email);
  return user?.sessionVersion ? null : { email: reg.email, user };
}

/**
 * Legt das Konto an. Die Adresse stammt ausschließlich aus dem signierten Link – niemand kann eine fremde vorbelegen.
 * Gibt es das Konto inzwischen, bleibt es unverändert: Man wird nur angemeldet (das Postfach ist bewiesen).
 */
export async function register(ctx: Ctx, input: unknown) {
  const { token, ...data } = RegisterInput.parse(input);
  const reg = await openRegistration(ctx, token);
  if (!reg) throw new UserError("Link ungültig oder abgelaufen – bitte neu anfordern");
  await ctx.db.insert(users).values({ ...data, email: reg.email }).onConflictDoNothing();
  return (await findByEmail(ctx, reg.email))!;
}

const activeUser = (ctx: Ctx, id: number) => ctx.db.query.users.findFirst({ where: and(eq(users.id, id), isNull(users.deletedAt)) });

/** Wen meldet dieser Link an (Login-Link, oder Registrierungslink eines vorhandenen Kontos)? Liest nur. */
export async function redeem(ctx: Ctx, token: string) {
  const login = verify<{ uid: number; v: number }>(token, "login", ctx.secret);
  if (!login) return (await openRegistration(ctx, token))?.user;
  const user = await activeUser(ctx, login.uid);
  return user?.sessionVersion === login.v ? user : undefined; // Abmelden und Löschen entwerten alte Links
}

export const sessionToken = (ctx: Ctx, user: { id: number; sessionVersion: number }) =>
  sign("session", { uid: user.id, v: user.sessionVersion }, ctx.secret, SESSION_TTL);

export async function sessionUser(ctx: Ctx, token: string) {
  const s = verify<{ uid: number; v: number }>(token, "session", ctx.secret);
  const user = s && (await activeUser(ctx, s.uid));
  return user && user.sessionVersion === s.v ? user : undefined;
}

/** Abmelden = alle Sitzungen dieses Users ungültig (auch gestohlene Cookies). */
export async function endAllSessions(ctx: Ctx, userId: number) {
  await ctx.db.update(users).set({ sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, userId));
}

/** Signierte Statusmeldung für die URL – fremde Texte (Phishing über ?error=…) werden nicht angezeigt. */
export type Flash = { kind: "error" | "info"; text: string };
export const sealFlash = (ctx: Ctx, f: Flash) => sign("flash", f, ctx.secret, 60_000);
export const openFlash = (ctx: Ctx, token: string) => verify<Flash>(token, "flash", ctx.secret);
