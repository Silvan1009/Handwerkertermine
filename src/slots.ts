import { and, desc, eq } from "drizzle-orm";
import { calendarsOf, conflict, type Calendar } from "./calendar";
import type { Ctx } from "./context";
import { options, type Category } from "./db/schema";
import { HOUR } from "./ratelimit";
import type { RequestCard, User } from "./requests";
import { addDays, dayKey, dayRange, parseLocal, weekday } from "./time";
import { urgencyOf } from "./urgency";

// Freie Zeiten zum Antippen. Ob etwas frei ist, entscheidet immer conflict() – dieselbe Regel wie beim Buchen.

/** Tagesabschnitte (Berliner Zeit) – für Wunschzeiten und Blocker. */
export const PARTS = { vormittag: ["08:00", "12:00"], nachmittag: ["12:00", "18:00"] } as const;
export type Part = keyof typeof PARTS;
export const PART_LABELS: Record<Part, string> = { vormittag: "Vormittag", nachmittag: "Nachmittag" };

/** So viele Tage im Voraus kann man Zeiten antippen. */
export const DAYS_AHEAD = 21;

/** Wählbare Termindauern in Minuten. */
export const DURATIONS = [60, 120, 240] as const;
export const DURATION_LABELS = { 60: "1 Stunde", 120: "2 Stunden", 240: "4 Stunden" } as const;
export type Duration = (typeof DURATIONS)[number];

export type Half = { day: string; part: Part; start: Date; end: Date; urgency: Category };
export type FreeHalf = Half & { free: boolean };

/** Wählbare Halbtage: Mo–Fr, von morgen bis Tag 21. „Heute“ geht nur als Notfall. */
export function halfDays(now: Date): Half[] {
  const today = dayKey(now);
  return Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(today, i + 1))
    .filter((day) => weekday(day) < 5)
    .flatMap((day) =>
      (Object.keys(PARTS) as Part[]).map((part) => {
        const [start, end] = PARTS[part].map((time) => parseLocal(`${day}T${time}`));
        return { day, part, start, end, urgency: urgencyOf([{ end }], now) };
      }),
    );
}

/** So viele Tage im Voraus geht „Eigene Zeit“ in einer neuen Anfrage, und zu diesen Uhrzeiten. */
const OWN_DAYS_AHEAD = 60;
export const OWN_HOURS = Array.from({ length: 15 }, (_, i) => `${String(i + 6).padStart(2, "0")}:00`); // 06–20 Uhr: 4 h enden noch am selben Tag

/** Tage für „Eigene Zeit“: ab morgen, auch Wochenenden, mit der Dringlichkeit, die sich daraus ergibt. */
export const ownDays = (now: Date): { day: string; urgency: Category }[] =>
  Array.from({ length: OWN_DAYS_AHEAD }, (_, i) => addDays(dayKey(now), i + 1)).map((day) => ({
    day, urgency: urgencyOf([{ end: dayRange(day)[1] }], now),
  }));

// Jede Uhrzeit wird je geladenem Kalender und Dauer nur einmal geprüft – sonst legen viele lange, überlappende Fenster
// (die ein Kunde frei wählen kann) den Server lahm.
const checked = new WeakMap<Calendar, Map<string, boolean>>();
function isFree(cal: Calendar, start: number, minutes: number) {
  let known = checked.get(cal);
  if (!known) checked.set(cal, (known = new Map()));
  const key = `${start}/${minutes}`;
  let free = known.get(key);
  if (free === undefined) known.set(key, (free = !conflict(cal, new Date(start), new Date(start + minutes * 60_000))));
  return free;
}

/** Freie künftige Startzeiten, zu denen ein Termin von `minutes` Minuten ganz in [from, to) passt: jede volle Stunde und,
 *  falls er noch bevorsteht, der Beginn des Fensters selbst (z. B. 13:30). */
export function freeStarts(cal: Calendar, from: Date, to: Date, minutes: number, now: Date, limit = Infinity): Date[] {
  const out: Date[] = [];
  const duration = minutes * 60_000;
  const nextHour = (t: number) => (Math.floor(t / HOUR) + 1) * HOUR; // Berlin liegt immer ganze Stunden neben UTC
  for (let s = from > now ? from.getTime() : nextHour(now.getTime()); s + duration <= to.getTime() && out.length < limit; s = nextHour(s)) {
    if (isFree(cal, s, minutes)) out.push(new Date(s));
  }
  return out;
}

/** Was Kunden sehen dürfen: je Halbtag nur, ob mindestens eine Stunde frei ist. */
export const freeHalves = (cal: Calendar, now: Date): FreeHalf[] =>
  halfDays(now).map((h) => ({ ...h, free: freeStarts(cal, h.start, h.end, DURATIONS[0], now, 1).length > 0 }));

/** Frühester freier Halbtag oder null (in den nächsten 3 Wochen ausgebucht). */
export const firstFree = (cal: Calendar, now: Date, halves = halfDays(now)) =>
  halves.find((h) => freeStarts(cal, h.start, h.end, DURATIONS[0], now, 1).length > 0) ?? null;

/** Kalender mehrerer Handwerker (eine Abfrage) von heute bis Tag 21 bzw. bis `until`, falls das später ist. */
export async function upcoming(ctx: Ctx, craftsmen: Pick<User, "id" | "maxPerDay">[], now: Date, until = now): Promise<Map<number, Calendar>> {
  const today = dayKey(now);
  const last = [addDays(today, DAYS_AHEAD), dayKey(until)].sort()[1];
  const items = await calendarsOf(ctx, craftsmen.map((c) => c.id), dayRange(today)[0], dayRange(last)[1]);
  return new Map(craftsmen.map((c) => [c.id, { items: items.get(c.id)!, max: c.maxPerDay }]));
}

/** Dauer des letzten Terminvorschlags des Handwerkers – als Vorauswahl, damit er sie nicht jedes Mal einstellen muss. */
export async function lastDuration(ctx: Ctx, craftsmanId: number): Promise<Duration> {
  const last = await ctx.db.query.options.findFirst({
    where: and(eq(options.proposedById, craftsmanId), eq(options.kind, "termin")),
    orderBy: desc(options.id),
  });
  const minutes = last && (last.end.getTime() - last.start.getTime()) / 60_000;
  return DURATIONS.find((d) => d === minutes) ?? 120;
}

/** Pro Wunschzeit und für „andere Zeiten“ werden höchstens so viele Uhrzeiten angeboten. */
const MAX_CHOICES = 6;

/** Zeiten zum Antippen auf einer Anfragekarte: für Kunden Halbtage, für Handwerker Uhrzeiten je Dauer. */
export type CardTimes =
  | { role: "kunde"; halves: FreeHalf[] }
  | {
      role: "handwerker";
      minutes: Duration; // vorausgewählt
      choices: { minutes: Duration; wishes: { id: number; start: Date; end: Date; starts: Date[] }[]; others: Date[] }[];
    };

/** Antippbare Zeiten für alle offenen Anfragen in `reqs` (Schlüssel: Anfrage-ID) – eine Kalenderabfrage für alle. */
export async function cardTimes(ctx: Ctx, user: User, reqs: RequestCard[], now = new Date()): Promise<Map<number, CardTimes>> {
  const open = reqs.filter((r) => !r.chosenOptionId && !r.cancelledAt);
  if (!open.length) return new Map();
  const wishesOf = (r: RequestCard) =>
    r.options.filter((o) => !o.rejected && o.kind === "zeitfenster" && o.proposedById === r.customerId && o.end > now);
  const until = new Date(Math.max(now.getTime(), ...open.flatMap((r) => wishesOf(r).map((o) => o.end.getTime()))));
  const craftsmen = [...new Map(open.map((r) => [r.craftsmanId, r.craftsman])).values()];
  const calendars = await upcoming(ctx, craftsmen, now, until);

  if (user.role === "kunde") {
    const halves = new Map([...calendars].map(([id, cal]) => [id, freeHalves(cal, now)]));
    return new Map(open.map((r) => [r.id, { role: "kunde", halves: halves.get(r.craftsmanId)! }]));
  }
  const cal = calendars.get(user.id)!;
  const minutes = await lastDuration(ctx, user.id);
  const others = new Map(DURATIONS.map((d) => [d, halfDays(now).flatMap((h) => freeStarts(cal, h.start, h.end, d, now, 1)).slice(0, MAX_CHOICES)]));
  return new Map(
    open.map((r) => [r.id, {
      role: "handwerker",
      minutes,
      choices: DURATIONS.map((d) => ({
        minutes: d,
        wishes: wishesOf(r).map(({ id, start, end }) => ({ id, start, end, starts: freeStarts(cal, start, end, d, now, MAX_CHOICES) })),
        others: others.get(d)!,
      })),
    }]),
  );
}
