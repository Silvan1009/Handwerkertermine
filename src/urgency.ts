import { and, eq, inArray, isNotNull, isNull, lte, or, type SQL } from "drizzle-orm";
import type { Ctx } from "./context";
import { alias, union } from "drizzle-orm/sqlite-core";
import { requests, users, type Category, type Rating } from "./db/schema";
import { DAY } from "./ratelimit";
import { dayKey, daysBetween } from "./time";

export const RATING_LABELS = {
  gut: "👍 passend",
  schlecht: "👎 übertrieben",
  katastrophe: "❌ stark übertrieben",
  unterschaetzt: "⬇️ dringender als angegeben",
} as const;

/**
 * Scoring der Dringlichkeit:
 * - Startguthaben 3, dann je Bewertung 👍 +1, 👎 −2, ❌ −5, ⬇️ 0 (nur Übertreibung wird bestraft).
 * - Nur die letzten 10 Bewertungen (nach Bewertungszeitpunkt) zählen → Sperre ist vorübergehend.
 * - Vom Handwerker zurückgenommene Bewertungen zählen nicht, solche mit offenem Einspruch erst nach 7 Tagen wieder.
 * - Score < 0 → keine Notfall-/kurzfristigen Anfragen. Normale/späte Termine bleiben möglich;
 *   gut bewertete davon heben die Sperre wieder auf (nach einem ❌ z. B. zwei 👍).
 */
export const RATING_POINTS = { gut: 1, schlecht: -2, katastrophe: -5, unterschaetzt: 0 } as const;
const START = 3;
const WINDOW = 10;
export const RESTRICTED: Category[] = ["notfall", "kurzfristig"];
/**
 * Dringlichkeit aus den Zeiten, die der Kunde anbietet: Es zählt die späteste. Wer nur morgen anbietet, braucht es
 * kurzfristig; wer auch nächste Woche kann, nicht. Tage sind Berliner Kalendertage („Notfall“ wählt der Kunde selbst).
 */
export function urgencyOf(windows: { end: Date }[], now: Date): Exclude<Category, "notfall"> {
  const latest = Math.max(...windows.map((w) => w.end.getTime()));
  const days = daysBetween(dayKey(now), dayKey(new Date(latest - 1))); // Ende um Mitternacht gehört zum Vortag
  return days <= 3 ? "kurzfristig" : days <= 10 ? "normal" : "spaet";
}

/** Gegen diese Bewertungen ist ein Einspruch möglich. */
export const APPEALABLE: Rating[] = ["schlecht", "katastrophe"];
export const LOCK_HINT =
  "Notfall- und kurzfristige Anfragen sind vorübergehend gesperrt. Gut eingeschätzte normale oder spätere Termine heben die Sperre wieder auf; " +
  "gegen eine Bewertung als übertrieben kannst du bei der Anfrage einmal Einspruch einlegen.";

/** Reine Funktion; ratings: neueste zuerst. */
export function scoreOf(ratings: Rating[]) {
  const score = ratings.slice(0, WINDOW).reduce((s, r) => s + RATING_POINTS[r], START);
  return { score, locked: score < 0 };
}

/** Bilanz in einem Satz. „Dringender als angegeben“ ist keine Übertreibung. */
export function summaryOf(ratings: Rating[]) {
  if (!ratings.length) return "Noch keine Bewertungen";
  return `${ratings.filter((r) => !APPEALABLE.includes(r)).length} von ${ratings.length} ohne Übertreibung`;
}

/** Ein offener Einspruch setzt die Bewertung nur so lange aus – entscheidet der Handwerker nicht, zählt sie danach wieder. */
export const APPEAL_PERIOD = 7 * DAY;
export const appealDeadline = (appealedAt: Date) => new Date(appealedAt.getTime() + APPEAL_PERIOD);
/** Einsprüche, die vor diesem Zeitpunkt eingelegt wurden, sind zum Zeitpunkt `now` abgelaufen. */
export const appealCutoff = (now: Date) => new Date(now.getTime() - APPEAL_PERIOD);

/** NAHTSTELLE (Agent frist): SQL-Bedingung, welche Bewertungen zum Zeitpunkt `now` zählen. */
export function ratingCounts(now: Date): SQL {
  // zurückgenommen zählt nie; offener Einspruch nur bis zum Fristablauf nicht
  return or(
    isNull(requests.appeal),
    eq(requests.appeal, "bestaetigt"),
    and(eq(requests.appeal, "offen"), lte(requests.appealedAt, appealCutoff(now))),
  )!;
}

/**
 * Gezählte Bewertungen je Kunde. Sie zählen pro Person: eigenes Konto, alle Konten mit derselben bestätigten Nummer (auch
 * gelöschte) und alle Anfragen, die unter ihr gestellt wurden – eine Sperre lässt sich weder mit einem neuen Konto noch
 * durch einen Nummernwechsel umgehen. Konten ohne Nummer zählen für sich. Drei Abfragen, vereinigt (jede nutzt einen Index;
 * ein gemeinsames ODER durchsuchte alle Anfragen); UNION zählt jede Anfrage je Kunde nur einmal.
 */
export function ratingRows(ctx: Ctx, customerIds: number[], now: Date) {
  const me = alias(users, "me");
  const author = alias(users, "author");
  const columns = { customerId: me.id, requestId: requests.id, rating: requests.urgencyRating, ratedAt: requests.ratedAt };
  const counted = and(inArray(me.id, customerIds), isNotNull(requests.urgencyRating), ratingCounts(now));
  return union(
    ctx.db.select(columns).from(me).innerJoin(requests, eq(requests.customerId, me.id)).where(counted),
    ctx.db.select(columns).from(me).innerJoin(author, eq(author.phoneHash, me.phoneHash)).innerJoin(requests, eq(requests.customerId, author.id)).where(counted),
    ctx.db.select(columns).from(me).innerJoin(requests, eq(requests.customerPhoneHash, me.phoneHash)).where(counted),
  );
}

/** NAHTSTELLE (Agent telefon): Bewertungsstand je Kunde. Welche Bewertungen zählen, entscheidet ausschließlich ratingCounts(now). */
export async function standingsOf(ctx: Ctx, customerIds: number[], now = new Date()) {
  const rows = customerIds.length ? await ratingRows(ctx, customerIds, now) : [];
  rows.sort((a, b) => (b.ratedAt?.getTime() ?? 0) - (a.ratedAt?.getTime() ?? 0) || b.requestId - a.requestId); // neueste zuerst
  return new Map(
    customerIds.map((id) => {
      const ratings = rows.filter((r) => r.customerId === id).slice(0, WINDOW).map((r) => r.rating!);
      return [id, { ratings, ...scoreOf(ratings) }] as const;
    }),
  );
}

export type Standing = Awaited<ReturnType<typeof standingsOf>> extends Map<number, infer S> ? S : never;

export const standingOf = async (ctx: Ctx, customerId: number, now = new Date()) =>
  (await standingsOf(ctx, [customerId], now)).get(customerId)!;
