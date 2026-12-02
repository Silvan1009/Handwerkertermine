import { and, eq, isNotNull, isNull, or, sql, type SQLWrapper } from "drizzle-orm";
import { UserError } from "./errors";
import type { Ctx } from "./context";
import { users } from "./db/schema";
import type { User } from "./requests";
import { firstFree, halfDays, upcoming } from "./slots";

export const CATEGORY_LABELS = {
  notfall: "Notfall",
  kurzfristig: "Kurzfristig (1–3 Tage)",
  normal: "Normal (4–10 Tage)",
  spaet: "Später (ab 11 Tagen)",
} as const;

/** Nimmt der Handwerker Notfälle an? Alles andere am Inserat („frei ab …“) ergibt sich aus seinem Kalender. */
export async function setNotfall(ctx: Ctx, user: User, notfall: boolean) {
  if (user.role !== "handwerker") throw new UserError("Nicht erlaubt");
  await ctx.db.update(users).set({ notfall }).where(eq(users.id, user.id));
}

export const PAGE_SIZE = 20;

/** Seite `page` (ab 1) einer Liste: lädt einen Eintrag mehr, um zu wissen, ob es eine nächste Seite gibt. */
export async function paged<T>(page: number, load: (limit: number, offset: number) => Promise<T[]>) {
  const rows = await load(PAGE_SIZE + 1, (Math.max(1, Math.floor(page) || 1) - 1) * PAGE_SIZE);
  return Object.assign(rows.slice(0, PAGE_SIZE), { more: rows.length > PAGE_SIZE });
}

// SQLite ignoriert Groß/Klein nur bei ASCII – Umlaute angleichen; % und _ aus der Eingabe gelten wörtlich
const fold = (col: SQLWrapper) => sql`lower(replace(replace(replace(${col}, 'Ä', 'ä'), 'Ö', 'ö'), 'Ü', 'ü'))`;
const escape = (s: string) => s.toLowerCase().replace(/[\\%_]/g, "\\$&");
const like = (col: SQLWrapper, pattern: string) => sql`${fold(col)} like ${pattern} escape '\\'`;

const isCraftsman = and(eq(users.role, "handwerker"), isNull(users.deletedAt)); // gelöschte Konten tauchen nicht auf

export type Search = { notfall?: boolean; trade?: string; place?: string };

/**
 * Suche: Gewerk enthält `trade`; `place` = PLZ beginnt damit oder Ort enthält es (jeweils ohne Groß/Klein); `notfall` = nur
 * Handwerker, die Notfälle annehmen. Wer am frühesten frei ist (`nextFree`), steht zuerst, Ausgebuchte (null) zuletzt.
 */
export async function findCraftsmen(ctx: Ctx, { notfall, trade, place }: Search = {}, page = 1, now = new Date()) {
  const t = trade?.trim(), p = place?.trim();
  const where = and(
    isCraftsman,
    notfall ? eq(users.notfall, true) : undefined,
    t ? like(users.trade, `%${escape(t)}%`) : undefined,
    p ? or(like(users.plz, `${escape(p)}%`), like(users.ort, `%${escape(p)}%`)) : undefined,
  );
  const { id, name, trade: gewerk, plz, ort, notfall: nimmtNotfaelle, maxPerDay } = users; // nichts Persönliches laden
  const found = await ctx.db
    .select({ id, name, trade: gewerk, plz, ort, notfall: nimmtNotfaelle, maxPerDay })
    .from(users)
    .where(where)
    .orderBy(users.name, users.id);
  // shortcut: „frei ab“ wird für alle Treffer im Speicher berechnet und sortiert – reicht für wenige Tausend Treffer je Suche
  const calendars = await upcoming(ctx, found, now);
  const halves = halfDays(now);
  const rank = (c: { nextFree: { start: Date } | null }) => c.nextFree?.start.getTime() ?? Number.MAX_SAFE_INTEGER;
  const sorted = found
    .map((c) => ({ ...c, nextFree: firstFree(calendars.get(c.id)!, now, halves) }))
    .sort((a, b) => rank(a) - rank(b)); // stabil: bei Gleichstand bleibt die Reihenfolge nach Name
  return paged(page, async (limit, offset) => sorted.slice(offset, offset + limit));
}

/** Ein Handwerker, den man anfragen kann – sonst undefined. */
export const findCraftsman = (ctx: Ctx, id: number) =>
  ctx.db.query.users.findFirst({ where: and(eq(users.id, id), isCraftsman) });

/** Alle vorhandenen Gewerke – als Eingabevorschläge für die Suche. */
export async function listTrades(ctx: Ctx) {
  const rows = await ctx.db.selectDistinct({ trade: users.trade }).from(users).where(and(isCraftsman, isNotNull(users.trade))).orderBy(users.trade);
  return rows.map((r) => r.trade!);
}
