// VERTRAG (vom Lead festgelegt): Signaturen und Semantik nicht ohne Absprache ändern.
import { and, eq, gt, inArray, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import type { Ctx } from "./context";
import { calendarEntries, options, requests, users } from "./db/schema";
import { UserError } from "./errors";
import type { User } from "./requests";
import { dayKey, dayRange, parseLocal } from "./time";

export type Entry = typeof calendarEntries.$inferSelect;

/** Ein Eintrag im Kalender des Handwerkers. */
export type CalendarItem =
  | { kind: "app"; start: Date; end: Date; title: string; requestId: number } // bestätigter, nicht stornierter App-Termin
  | { kind: "extern" | "blocker"; start: Date; end: Date; title: string; entryId: number };

/** Alles, was über „frei“ entscheidet: Einträge (mindestens die ganzen betroffenen Tage) und max. Termine pro Tag. */
export type Calendar = { items: CalendarItem[]; max: number | null };

function craftsmanOnly(user: User) {
  if (user.role !== "handwerker") throw new UserError("Nicht erlaubt");
}

// Formularwerte sind Berliner Ortszeit; Date-Objekte (Tests) werden direkt übernommen.
const LocalDate = z.preprocess((v) => (typeof v === "string" ? parseLocal(v) : v), z.date("Ungültiges Datum"));

const EntryInput = z
  .object({
    kind: z.enum(["extern", "blocker"]),
    start: LocalDate,
    end: LocalDate,
    title: z.string().trim().max(200, "Titel zu lang (max. 200 Zeichen)").optional().transform((t) => t || null),
  })
  .refine((e) => e.end > e.start, "Ende muss nach Beginn liegen");

/** Externen Termin oder Blocker anlegen. input: { kind: "extern"|"blocker", start, end, title? }; start/end als
 *  datetime-local-String (Berliner Zeit) oder Date. Nur Handwerker, für sich selbst. */
export async function addEntry(ctx: Ctx, user: User, input: unknown): Promise<Entry> {
  craftsmanOnly(user);
  const [row] = await ctx.db.insert(calendarEntries).values({ ...EntryInput.parse(input), craftsmanId: user.id }).returning();
  return row;
}

/** Zeitraum aus Tag(en) und Uhrzeiten (HH:MM). Ohne Uhrzeiten gelten ganze Tage, ohne `lastDay` nur der eine Tag. */
export function entrySpan({ day, lastDay, from, to }: { day: string; lastDay?: string; from?: string; to?: string }) {
  const last = lastDay || day;
  if (!from && !to) return { start: dayRange(day)[0], end: dayRange(last)[1] };
  if (!from || !to) throw new UserError("Bitte Uhrzeit von und bis angeben (oder beide leer lassen)");
  return { start: parseLocal(`${day}T${from}`), end: parseLocal(`${last}T${to}`) };
}

/** Eigenen Eintrag löschen. */
export async function deleteEntry(ctx: Ctx, user: User, entryId: number): Promise<void> {
  const deleted = await ctx.db
    .delete(calendarEntries)
    .where(and(eq(calendarEntries.id, entryId), eq(calendarEntries.craftsmanId, user.id)))
    .returning();
  if (!deleted.length) throw new UserError("Nicht erlaubt");
}

// "" aus dem Formular = unbegrenzt
const MAX = "Termine pro Tag: ganze Zahl von 1 bis 50 (leer = unbegrenzt)";
const MaxInput = z.object({
  maxPerDay: z.preprocess((v) => (v === "" ? null : Number(v)), z.number(MAX).int(MAX).min(1, MAX).max(50, MAX).nullable()),
});

/** Max. Termine pro Tag. input: { maxPerDay: "" (= unbegrenzt) | Zahl ≥ 1 }. Nur Handwerker. */
export async function setMaxPerDay(ctx: Ctx, user: User, input: unknown): Promise<void> {
  craftsmanOnly(user);
  await ctx.db.update(users).set(MaxInput.parse(input)).where(eq(users.id, user.id));
}

const short = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Kalendereinträge mehrerer Handwerker, die [from, to) überschneiden, je Handwerker sortiert nach Start. */
export async function calendarsOf(ctx: Ctx, craftsmanIds: number[], from: Date, to: Date): Promise<Map<number, CalendarItem[]>> {
  const out = new Map(craftsmanIds.map((id) => [id, [] as CalendarItem[]]));
  if (!craftsmanIds.length) return out;
  const [app, entries] = await Promise.all([
    ctx.db
      .select({ craftsmanId: requests.craftsmanId, requestId: requests.id, start: options.start, end: options.end, name: users.name, description: requests.description })
      .from(requests)
      .innerJoin(options, eq(options.id, requests.chosenOptionId))
      .innerJoin(users, eq(users.id, requests.customerId))
      .where(and(inArray(requests.craftsmanId, craftsmanIds), isNull(requests.cancelledAt), lt(options.start, to), gt(options.end, from))),
    ctx.db
      .select()
      .from(calendarEntries)
      .where(and(inArray(calendarEntries.craftsmanId, craftsmanIds), lt(calendarEntries.start, to), gt(calendarEntries.end, from))),
  ]);
  for (const a of app)
    out.get(a.craftsmanId)!.push({ kind: "app", start: a.start, end: a.end, requestId: a.requestId, title: short(`${a.name}: ${a.description}`) });
  for (const e of entries)
    out.get(e.craftsmanId)!.push({
      kind: e.kind, start: e.start, end: e.end, entryId: e.id,
      title: e.title ?? (e.kind === "extern" ? "Externer Termin" : "Blockiert"),
    });
  for (const items of out.values()) items.sort((a, b) => a.start.getTime() - b.start.getTime());
  return out;
}

/** Alle Kalendereinträge eines Handwerkers, die [from, to) überschneiden, sortiert nach Start. */
export const calendarItems = async (ctx: Ctx, craftsmanId: number, from: Date, to: Date): Promise<CalendarItem[]> =>
  (await calendarsOf(ctx, [craftsmanId], from, to)).get(craftsmanId)!;

// Termine je Tag, einmal pro geladenem Kalender gezählt – bei der Suche nach freien Zeiten läuft conflict sehr oft
const perDay = new WeakMap<CalendarItem[], Map<string, number>>();
function countsPerDay(items: CalendarItem[]) {
  let counts = perDay.get(items);
  if (!counts) {
    perDay.set(items, (counts = new Map()));
    for (const i of items)
      if (i.kind !== "blocker") {
        const day = dayKey(i.start);
        counts.set(day, (counts.get(day) ?? 0) + 1);
      }
  }
  return counts;
}

/**
 * DIE Regel für „frei“ – gilt für angebotene Zeiten (slots.ts) genauso wie beim Buchen (assertBookable).
 * Liefert den Grund, warum [start, end) nicht geht, sonst null: blockiert, Überschneidung mit einem App- oder externen
 * Termin oder der Tag (Berliner Zeit, Tag von start) hat seine Kapazität erreicht. Den Grund darf nur der Handwerker
 * erfahren: vor jeder Ausgabe durch reasonFor schicken.
 */
export function conflict({ items, max }: Calendar, start: Date, end: Date): string | null {
  const hits = items.filter((i) => i.start < end && i.end > start);
  if (hits.some((i) => i.kind === "blocker")) return "Der Handwerker hat diesen Zeitraum blockiert";
  if (hits.length) return "Der Zeitraum überschneidet sich mit einem anderen Termin";
  if (max == null) return null;
  // Kapazität: Termine (App + extern), die an diesem Tag beginnen
  return (countsPerDay(items).get(dayKey(start)) ?? 0) >= max ? "An diesem Tag sind keine Termine mehr frei" : null;
}

/** Was `viewer` erfahren darf: Kunden nur, DASS etwas nicht frei ist – nie, warum. */
export const reasonFor = (viewer: Pick<User, "role">, reason: string) =>
  viewer.role === "handwerker" ? reason : "Dieser Zeitraum ist nicht frei";

/** Wirft UserError, wenn [start, end) beim Handwerker nicht frei ist (siehe conflict) – mit dem Grund, den `viewer` sehen darf. */
export async function assertBookable(ctx: Ctx, craftsmanId: number, start: Date, end: Date, viewer: Pick<User, "role">): Promise<void> {
  const reason = conflict(await loadCalendar(ctx, craftsmanId, start, end), start, end);
  if (reason) throw new UserError(reasonFor(viewer, reason));
}

/** Kalender eines Handwerkers für [start, end) – mit den ganzen Tagen drumherum, damit die Kapazität stimmt. */
export async function loadCalendar(ctx: Ctx, craftsmanId: number, start: Date, end: Date): Promise<Calendar> {
  const [items, craftsman] = await Promise.all([
    calendarItems(ctx, craftsmanId, dayRange(dayKey(start))[0], dayRange(dayKey(end))[1]),
    ctx.db.query.users.findFirst({ where: eq(users.id, craftsmanId), columns: { maxPerDay: true } }),
  ]);
  return { items, max: craftsman?.maxPerDay ?? null };
}
