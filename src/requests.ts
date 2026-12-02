import { and, desc, eq, exists, gt, gte, isNotNull, isNull, lt, lte, ne, notExists, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { z } from "zod";
import { sign, verify } from "./accounts";
import type { Ctx } from "./context";
import type { Db } from "./db";
import { CATEGORIES, RATINGS, calendarEntries, images, options, requests, users } from "./db/schema";
import { CATEGORY_LABELS, paged } from "./availability";
import { APPEALABLE, LOCK_HINT, RATING_LABELS, RESTRICTED, appealCutoff, appealDeadline, standingOf, urgencyOf } from "./urgency";
import { conditionsFor } from "./pricing";
import { UserError } from "./errors";
import { validId } from "./ids";
import { DAY, HOUR } from "./ratelimit";
import { LocalDate, dayKey, dayRange, formatLocal, formatRange } from "./time";
import { assertBookable, conflict, loadCalendar, reasonFor } from "./calendar";
import { DURATIONS, freeStarts, type Duration } from "./slots";
import { PHONE_REQUIRED } from "./phone";

export type User = typeof users.$inferSelect;
type Parties = { id: number; customerId: number; craftsmanId: number; customer: User; craftsman: User; description: string };
type Involved = { customerId: number; craftsmanId: number };

function deny(): never {
  throw new UserError("Nicht erlaubt");
}

/** Wirft, wenn der User nicht an der Anfrage beteiligt ist. */
function participant<T extends Involved>(req: T | undefined, user: User): T {
  if (!req || (req.customerId !== user.id && req.craftsmanId !== user.id)) deny();
  return req;
}

/** Wirft, wenn die Anfrage storniert wurde – danach ist keine Aktion mehr möglich. */
function active<T extends { cancelledAt: Date | null }>(req: T): T {
  if (req.cancelledAt) throw new UserError("Anfrage wurde storniert");
  return req;
}

function loadRequest(db: Db, id: number) {
  validId(id);
  return db.query.requests.findFirst({ where: eq(requests.id, id), with: { customer: true, craftsman: true } });
}

const ANSWER_TTL = 7 * DAY;
/**
 * Antwort-Link für Mails: öffnet ohne Anmeldung genau EINE Anfrage – nur zum Annehmen, Zusagen, Vorschlagen, Ablehnen.
 * Bewusst nicht an sessionVersion gebunden: Er soll gerade auch nach dem Abmelden funktionieren.
 */
export const answerUrl = (ctx: Ctx, userId: number, requestId: number) =>
  `${ctx.appUrl}/antwort/${sign("antwort", { uid: userId, rid: requestId }, ctx.secret, ANSWER_TTL)}`;

/** Wer darf mit diesem Antwort-Link auf welche Anfrage? null = ungültig, abgelaufen, Konto gelöscht oder nicht beteiligt. */
export async function openAnswer(ctx: Ctx, token: string, now = Date.now()) {
  const t = verify<{ uid: number; rid: number }>(token, "antwort", ctx.secret, now);
  const req = t && (await loadRequest(ctx.db, t.rid));
  if (!req) return null;
  const user = [req.customer, req.craftsman].find((u) => u.id === t.uid && !u.deletedAt);
  return user ? { user, requestId: req.id } : null;
}

/**
 * Benachrichtigt die jeweils andere Partei. Ein Mailfehler darf die bereits gespeicherte Aktion nicht kippen.
 * `answer`: Es geht um den Termin – der Link führt ohne Anmeldung direkt zur Anfrage.
 */
async function notifyOther(ctx: Ctx, req: Parties, user: User, subject: string, extra?: string, answer = false) {
  const other = req.customerId === user.id ? req.craftsman : req.customer;
  if (other.deletedAt) return; // gelöschtes Konto: keine Mail an die Platzhalter-Adresse
  try {
    await ctx.send(other.email, subject, `${subject}\n\n${extra ? `${extra}\n\n` : ""}Anfrage: ${req.description}\n\n${
      answer ? `Ansehen und antworten (ohne Anmeldung, 7 Tage gültig):\n${answerUrl(ctx, other.id, req.id)}` : ctx.appUrl}`);
  } catch (e) {
    console.error("Mailversand fehlgeschlagen", e);
  }
}

type Proposal = { proposedById: number; rejected: boolean; kind: "termin" | "zeitfenster"; start: Date; end: Date };

/** Gilt dieser Vorschlag noch? In einer Wunschzeit des Kunden kann man bis zu ihrem Ende zusagen, alles andere nur vor Beginn. */
export const isLive = (o: Proposal, customerId: number, now: Date) =>
  !o.rejected && (o.kind === "zeitfenster" && o.proposedById === customerId ? o.end : o.start) > now;

export function statusOf(r: { customerId: number; cancelledAt: Date | null; chosenOptionId: number | null; options: Proposal[] }, now = new Date()) {
  if (r.cancelledAt) return "storniert";
  if (r.chosenOptionId) return "bestätigt";
  if (r.options.some((o) => isLive(o, r.customerId, now))) return "Vorschläge offen";
  if (r.options.some((o) => !o.rejected)) return "Vorschläge abgelaufen – neue nötig";
  if (r.options.length) return "abgelehnt – neuer Vorschlag nötig";
  return "wartet auf Vorschlag";
}

/** Wer ist beim Termin am Zug? Annehmen kann nur die Gegenseite; ohne offenen Vorschlag ist der Handwerker dran. */
export function turnOf(
  r: Involved & { cancelledAt: Date | null; chosenOptionId: number | null; options: Proposal[] },
  userId: number,
  now = new Date(),
): "du" | "gegenseite" | null {
  if (r.cancelledAt || r.chosenOptionId) return null;
  const open = r.options.filter((o) => isLive(o, r.customerId, now));
  const mine = open.length ? open.some((o) => o.proposedById !== userId) : r.craftsmanId === userId;
  return mine ? "du" : "gegenseite";
}

/** Dasselbe wie turnOf(…) === "du", aber in SQL – für Sortierung und Zähler (requests.test.ts vergleicht beide). */
function myTurn(ctx: Ctx, user: User, now: Date) {
  const wish = and(eq(options.kind, "zeitfenster"), eq(options.proposedById, requests.customerId))!;
  const live = and(eq(options.rejected, false), or(and(wish, gt(options.end, now)), and(sql`not (${wish})`, gt(options.start, now))));
  const proposed = (by?: SQL) =>
    exists(ctx.db.select({ id: options.id }).from(options).where(and(eq(options.requestId, requests.id), live, by)));
  const turn = user.role === "handwerker" ? or(proposed(ne(options.proposedById, user.id)), sql`not ${proposed()}`) : proposed(ne(options.proposedById, user.id));
  return and(isOpen, turn)!;
}
const isOpen = and(isNull(requests.chosenOptionId), isNull(requests.cancelledAt))!;
const mine = (user: User) => eq(user.role === "kunde" ? requests.customerId : requests.craftsmanId, user.id);

/** Bei wie vielen Anfragen ist der User am Zug? */
export const countMyTurn = (ctx: Ctx, user: User, now = new Date()) => ctx.db.$count(requests, and(mine(user), myTurn(ctx, user, now)));

const span = { start: LocalDate, end: LocalDate };
type Span = { start: Date; end: Date };
const forward = (o: Span) => o.end > o.start;
const notTooLong = (o: Span) => o.end.getTime() - o.start.getTime() <= 31 * DAY;
const MAX_WINDOWS = 30;

const Window = z.object(span).refine(forward, "Ende muss nach Beginn liegen").refine(notTooLong, "Zeitraum zu lang (höchstens 31 Tage)");
const RequestInput = z.object({
  craftsmanId: z.coerce.number().int(),
  description: z.string().trim().min(1, "Beschreibung fehlt").max(2000),
  notfall: z.boolean().default(false),
  zeiten: z.array(Window).max(MAX_WINDOWS, `Höchstens ${MAX_WINDOWS} Zeiten`).default([]),
});

/**
 * Wirft, wenn eine Zeit vergangen oder beim Handwerker nicht frei ist. In einem Zeitfenster des Kunden genügt eine freie
 * Stunde (der Handwerker sucht sich darin eine Uhrzeit aus), alles andere muss ganz frei sein.
 */
async function assertOffer(ctx: Ctx, craftsmanId: number, user: User, zeiten: (Span & { kind: string })[], now: Date) {
  if (zeiten.some((z) => z.start <= now)) throw new UserError("Vorschlag liegt in der Vergangenheit");
  if (zeiten.some((z) => z.end.getTime() - now.getTime() > 3650 * DAY)) throw new UserError("Zeiten gehen höchstens 10 Jahre im Voraus");
  const times = zeiten.flatMap((z) => [z.start.getTime(), z.end.getTime()]);
  const cal = await loadCalendar(ctx, craftsmanId, new Date(Math.min(...times)), new Date(Math.max(...times)));
  for (const z of zeiten) {
    const anyHour = user.role === "kunde" && z.kind === "zeitfenster" && freeStarts(cal, z.start, z.end, DURATIONS[0], now, 1).length > 0;
    const reason = !anyHour && conflict(cal, z.start, z.end);
    if (reason) throw new UserError(reasonFor(user, reason));
  }
}

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"]; // kein SVG (könnte Skripte enthalten)
const Images = z
  .array(z.file().max(10_000_000, "Bild zu groß (max. 10 MB)").mime(IMAGE_TYPES, "Nur JPEG, PNG, WebP oder GIF"))
  .max(5, "Höchstens 5 Bilder");

const SIGNATURES: [mime: string, pattern: RegExp][] = [
  ["image/jpeg", /^\xff\xd8\xff/],
  ["image/png", /^\x89PNG\r\n\x1a\n/],
  ["image/gif", /^GIF8[79]a/],
  ["image/webp", /^RIFF[^]{4}WEBP/],
];

/** Foto samt Typ, wie ihn der Inhalt verrät – dem vom Absender gemeldeten Typ ist nicht zu trauen. */
async function photo(file: File) {
  const data = Buffer.from(await file.arrayBuffer());
  const head = data.toString("latin1", 0, 12);
  const mime = SIGNATURES.find(([, pattern]) => pattern.test(head))?.[0];
  if (!mime) throw new UserError("Nur JPEG, PNG, WebP oder GIF");
  return { mime, data };
}

/**
 * Anfrage mit Wunschzeiten (`zeiten`) oder als Notfall (= ein Fenster über die nächsten 24 h). Die Dringlichkeit ergibt sich
 * daraus. Wunschzeiten sind Vorschläge des Kunden: Der Handwerker kann darin sofort fest zusagen (pickTime).
 */
export async function createRequest(ctx: Ctx, user: User, input: unknown, files: unknown = [], now = new Date()) {
  if (user.role !== "kunde") deny();
  const { notfall, zeiten, ...data } = RequestInput.parse(input);
  const photos = Images.parse(files);
  if (!notfall && !zeiten.length) throw new UserError("Bitte mindestens eine Zeit antippen");
  const photoRows = await Promise.all(photos.map(photo));
  const craftsman = await ctx.db.query.users.findFirst({
    where: and(eq(users.id, data.craftsmanId), eq(users.role, "handwerker"), isNull(users.deletedAt)),
  });
  if (!craftsman) throw new UserError("Handwerker unbekannt");
  if (notfall && !craftsman.notfall) throw new UserError("Dieser Handwerker nimmt keine Notfälle an");
  const urgency = notfall ? "notfall" : urgencyOf(zeiten, now);
  if (RESTRICTED.includes(urgency) && !user.phoneHash) throw new UserError(PHONE_REQUIRED);
  if (RESTRICTED.includes(urgency) && (await standingOf(ctx, user.id)).locked)
    throw new UserError("Wegen zu vieler unpassender Dringlichkeitsangaben sind Notfall- und kurzfristige Anfragen vorübergehend gesperrt");
  ctx.limit(`request:${user.id}`, 10, DAY); // Anfragen lösen Mails mit Freitext aus → Spam-Bremse
  const windows = (notfall ? [{ start: now, end: new Date(now.getTime() + DAY) }] : zeiten).map((z) => ({ ...z, kind: "zeitfenster" as const }));
  // Beim Notfall entscheidet der Handwerker selbst, ob er etwas frei macht; beim Zusagen wird voll geprüft.
  if (!notfall) {
    await assertOffer(ctx, craftsman.id, user, windows, now);
    if (windows.some((w) => dayKey(w.start) === dayKey(now))) throw new UserError("Heute geht nur als Notfall – bitte Zeiten ab morgen wählen");
  }
  const earlier = await ctx.db.query.requests.findFirst({
    where: and(eq(requests.customerId, user.id), eq(requests.craftsmanId, craftsman.id), isNotNull(requests.chosenOptionId), isNull(requests.cancelledAt)),
  });
  const conditions = conditionsFor(craftsman.pricing ?? {}, { urgency, firstCustomer: !earlier });
  // Eine Batch-Anweisung = atomar: nie eine Anfrage ohne ihre Zeiten oder Fotos. Die eben angelegte Anfrage hat die höchste ID.
  const requestId = sql`(select max(${requests.id}) from ${requests})`;
  const [[row]] = await ctx.db.batch([
    ctx.db.insert(requests).values({
      ...data, urgency, conditions, customerId: user.id,
      customerPhoneHash: sql`(select ${users.phoneHash} from ${users} where ${users.id} = ${user.id})`, // Stand jetzt, nicht der der Sitzung
    }).returning(),
    ctx.db.insert(options).values(windows.map((w) => ({ ...w, requestId, proposedById: user.id }))),
    ...(photoRows.length ? [ctx.db.insert(images).values(photoRows.map((p) => ({ ...p, requestId })))] : []),
  ]);
  const wishes = notfall ? "So schnell wie möglich (in den nächsten 24 Stunden)" : `Wunschzeiten:\n${listTimes(windows)}`;
  await notifyOther(ctx, { ...row, customer: user, craftsman }, user, `Neue Anfrage von ${user.name} – ${CATEGORY_LABELS[urgency]}`, wishes, true);
  return row;
}

const listTimes = (times: Span[]) =>
  times.toSorted((a, b) => a.start.getTime() - b.start.getTime()).map((t) => `• ${formatRange(t.start, t.end)}`).join("\n");

/** So viele Vorschläge sammelt eine Anfrage höchstens (genug für mehrere Runden). */
const MAX_PROPOSALS = 200;

const ProposalInput = z.object({
  requestId: z.coerce.number().int(),
  zeiten: z
    .array(
      z.object({ kind: z.enum(["termin", "zeitfenster"]), ...span })
        .refine(forward, "Ende muss nach Beginn liegen")
        .refine(notTooLong, "Zeitraum zu lang (höchstens 31 Tage)"),
    )
    .min(1, "Bitte mindestens eine Zeit auswählen")
    .max(MAX_WINDOWS, `Höchstens ${MAX_WINDOWS} Zeiten`),
});

/** Legt einen Vorschlag an – aber nur, wenn `where` auf seine Anfrage zutrifft (eine einzige, atomare Anweisung). */
function insertOptionIf(ctx: Ctx, o: Omit<typeof options.$inferInsert, "requestId">, where: SQL) {
  return ctx.db
    .insert(options)
    .select(
      ctx.db // Reihenfolge wie in der Tabelle
        .select({
          id: sql<number>`null`.as("id"),
          requestId: requests.id,
          proposedById: sql<number>`${o.proposedById}`.as("by"),
          kind: sql<typeof o.kind>`${o.kind}`.as("kind"),
          start: sql<Date>`${sql.param(o.start, options.start)}`.as("start"),
          end: sql<Date>`${sql.param(o.end, options.end)}`.as("end"),
          rejected: sql<boolean>`0`.as("rejected"),
        })
        .from(requests)
        .where(where),
    )
    .returning();
}

/**
 * Vorschläge (Handwerker) oder Gegenvorschläge (Kunde) – mehrere auf einmal, mit einer Mail. Sie ersetzen die offenen
 * Vorschläge der Gegenseite: So ist beim Termin immer genau eine Seite dran.
 */
export async function proposeOptions(ctx: Ctx, user: User, input: unknown, now = new Date()) {
  const { requestId, zeiten } = ProposalInput.parse(input);
  const req = active(participant(await loadRequest(ctx.db, requestId), user));
  if (req.chosenOptionId) throw new UserError("Anfrage ist bereits bestätigt");
  if (user.id === req.craftsmanId && zeiten.length > 6) throw new UserError("Höchstens 6 Zeiten");
  await assertOffer(ctx, req.craftsmanId, user, zeiten, now);
  if ((await ctx.db.$count(options, eq(options.requestId, req.id))) + zeiten.length > MAX_PROPOSALS)
    throw new UserError("Zu dieser Anfrage gibt es schon zu viele Vorschläge – bitte stellt eine neue");
  ctx.limit(`propose:${user.id}:${req.id}`, 20, HOUR); // jeder Vorschlag löst eine Mail aus
  const stillOpen = and(eq(requests.id, req.id), isOpen)!;
  const [, ...inserted] = await ctx.db.batch([
    ctx.db
      .update(options)
      .set({ rejected: true })
      .where(and(
        eq(options.requestId, req.id), ne(options.proposedById, user.id), eq(options.rejected, false),
        exists(ctx.db.select({ id: requests.id }).from(requests).where(stillOpen)),
      )),
    ...zeiten.map((z) => insertOptionIf(ctx, { ...z, proposedById: user.id }, stillOpen)),
  ]);
  const rows = inserted.flat();
  if (!rows.length) throw new UserError("Anfrage wurde inzwischen geändert – bitte neu laden");
  await notifyOther(ctx, req, user, `${rows.length > 1 ? "Neue Terminvorschläge" : "Neuer Terminvorschlag"} von ${user.name}`, listTimes(rows), true);
  return rows;
}

type Loaded = NonNullable<Awaited<ReturnType<typeof loadRequest>>>;

/**
 * Bedingung und Konditionen für eine Bestätigung von `slot`. Alle Prüfungen stecken als Unterabfragen in EINER Anweisung –
 * atomar auch bei Doppelklick, gleichzeitigem Ablehnen/Storno oder gleichzeitiger Annahme einer anderen Anfrage.
 * `basisId`: der Vorschlag, auf den sich die Zusage stützt (bei pickTime das Wunschfenster) – er muss noch offen sein.
 */
function confirmation(ctx: Ctx, req: Loaded, slot: Span, basisId: number) {
  const stillOpen = ctx.db.select().from(options).where(and(eq(options.id, basisId), eq(options.rejected, false)));
  const other = alias(requests, "other");
  const chosen = alias(options, "chosen");
  const confirmed = and(isNotNull(other.chosenOptionId), isNull(other.cancelledAt), ne(other.id, req.id));
  // überschneidender bestätigter App-Termin desselben Handwerkers
  const clash = ctx.db
    .select({ id: other.id })
    .from(other)
    .innerJoin(chosen, eq(chosen.id, other.chosenOptionId))
    .where(and(confirmed, eq(other.craftsmanId, req.craftsmanId), lt(chosen.start, slot.end), gt(chosen.end, slot.start)));
  // überschneidender Blocker oder externer Termin im Kalender – auch einer, der eben erst dazugekommen ist
  const entries = (...where: SQL[]) =>
    ctx.db.select({ n: sql`count(*)` }).from(calendarEntries).where(and(eq(calendarEntries.craftsmanId, req.craftsmanId), ...where));
  const entryClash = ctx.db.select({ id: calendarEntries.id }).from(calendarEntries).where(
    and(eq(calendarEntries.craftsmanId, req.craftsmanId), lt(calendarEntries.start, slot.end), gt(calendarEntries.end, slot.start)),
  );
  // Termine pro Tag (App + extern, die an diesem Tag beginnen) – dieselbe Regel wie conflict()
  const [from, to] = dayRange(dayKey(slot.start));
  const booked = ctx.db
    .select({ n: sql`count(*)` })
    .from(other)
    .innerJoin(chosen, eq(chosen.id, other.chosenOptionId))
    .where(and(confirmed, eq(other.craftsmanId, req.craftsmanId), gte(chosen.start, from), lt(chosen.start, to)));
  const external = entries(eq(calendarEntries.kind, "extern"), gte(calendarEntries.start, from), lt(calendarEntries.start, to));
  const room = ctx.db.select({ id: users.id }).from(users).where(
    and(eq(users.id, req.craftsmanId), or(isNull(users.maxPerDay), sql`(${booked}) + (${external}) < ${users.maxPerDay}`)),
  );
  // anderer bestätigter Auftrag desselben Kunden beim Handwerker → kein Erstkundenrabatt (auch bei parallelen Anfragen nur einmal)
  const repeat = ctx.db
    .select({ id: other.id })
    .from(other)
    .where(and(confirmed, eq(other.customerId, req.customerId), eq(other.craftsmanId, req.craftsmanId)));
  const withoutFirst = JSON.stringify(req.conditions.filter((c) => c.kind !== "erstkunde"));
  return {
    where: and(eq(requests.id, req.id), isOpen, exists(stillOpen), notExists(clash), notExists(entryClash), exists(room))!,
    conditions: sql`CASE WHEN ${exists(repeat)} THEN ${withoutFirst} ELSE ${requests.conditions} END`,
  };
}

/** Nach einer Bestätigung: Hat sie nicht geklappt, eine möglichst genaue Meldung – sonst Mail mit dem Termin. */
async function confirmed<T>(ctx: Ctx, req: Loaded, user: User, slot: Span, row: T | undefined): Promise<T> {
  if (!row) {
    await assertBookable(ctx, req.craftsmanId, slot.start, slot.end, user); // passende Meldung, falls inzwischen belegt
    throw new UserError("Die Anfrage wurde bereits bestätigt oder geändert – bitte neu laden");
  }
  await notifyOther(ctx, req, user, `Termin bestätigt von ${user.name}`, `Termin: ${formatRange(slot.start, slot.end)}`, true);
  return row;
}

/** Vorschlag der Gegenseite annehmen. `requestId` muss passen – daran hängt, was ein Antwort-Link darf. */
export async function chooseOption(ctx: Ctx, user: User, requestId: number, optionId: number, now = new Date()) {
  validId(requestId);
  validId(optionId);
  const opt = await ctx.db.query.options.findFirst({ where: and(eq(options.id, optionId), eq(options.requestId, requestId)) });
  if (!opt) deny();
  const req = active(participant(await loadRequest(ctx.db, requestId), user));
  if (opt.proposedById === user.id) throw new UserError("Eigene Vorschläge kann nur die Gegenseite annehmen");
  if (opt.proposedById === req.customerId && opt.kind === "zeitfenster") throw new UserError("Bitte eine Uhrzeit in der Wunschzeit auswählen");
  if (opt.rejected) throw new UserError("Vorschlag wurde abgelehnt");
  if (req.chosenOptionId) throw new UserError("Anfrage ist bereits bestätigt");
  if (opt.start <= now) throw new UserError("Vorschlag liegt in der Vergangenheit");
  await assertBookable(ctx, req.craftsmanId, opt.start, opt.end, user); // Kalender kann sich seit dem Vorschlag geändert haben
  const { where, conditions } = confirmation(ctx, req, opt, opt.id);
  const [row] = await ctx.db.update(requests).set({ chosenOptionId: opt.id, conditions }).where(where).returning();
  return confirmed(ctx, req, user, opt, row);
}

const PickInput = z.object({
  requestId: z.coerce.number().int(),
  start: LocalDate,
  minutes: z.coerce.number().refine((m): m is Duration => DURATIONS.includes(m as Duration), "Ungültige Dauer"),
});

/**
 * „Ein Tipp, und der Termin steht“: Der Handwerker wählt eine Uhrzeit innerhalb einer offenen Wunschzeit des Kunden.
 * Der hat mit der Wunschzeit schon zugestimmt – der Termin ist sofort bestätigt.
 */
export async function pickTime(ctx: Ctx, user: User, input: unknown, now = new Date()) {
  const { requestId, start, minutes } = PickInput.parse(input);
  const req = active(participant(await loadRequest(ctx.db, requestId), user));
  if (req.craftsmanId !== user.id) deny();
  if (req.chosenOptionId) throw new UserError("Anfrage ist bereits bestätigt");
  if (start <= now) throw new UserError("Diese Zeit liegt in der Vergangenheit");
  const slot = { start, end: new Date(start.getTime() + minutes * 60_000) };
  const wish = await ctx.db.query.options.findFirst({
    where: and(
      eq(options.requestId, req.id), eq(options.proposedById, req.customerId), eq(options.kind, "zeitfenster"), eq(options.rejected, false),
      lte(options.start, slot.start), gte(options.end, slot.end),
    ),
  });
  if (!wish) throw new UserError("Diese Zeit liegt in keiner offenen Wunschzeit des Kunden");
  await assertBookable(ctx, req.craftsmanId, slot.start, slot.end, user);
  const { where, conditions } = confirmation(ctx, req, slot, wish.id);
  // Termin anlegen und bestätigen in einem Batch mit derselben Bedingung: entweder beides oder nichts.
  const [, [row]] = await ctx.db.batch([
    insertOptionIf(ctx, { ...slot, kind: "termin", proposedById: user.id }, where),
    ctx.db.update(requests)
      .set({ chosenOptionId: sql`(select max(${options.id}) from ${options})`, conditions }) // = der eben angelegte Termin
      .where(where).returning(),
  ]);
  return confirmed(ctx, req, user, slot, row);
}

/** Lehnt alle offenen Vorschläge der Gegenseite ab. */
export async function rejectOptions(ctx: Ctx, user: User, requestId: number) {
  const req = active(participant(await loadRequest(ctx.db, requestId), user));
  if (req.chosenOptionId) throw new UserError("Anfrage ist bereits bestätigt");
  const rejected = await ctx.db
    .update(options)
    .set({ rejected: true })
    .where(
      and(
        eq(options.requestId, req.id),
        ne(options.proposedById, user.id),
        eq(options.rejected, false),
        // atomar: nicht ablehnen, falls inzwischen bestätigt oder storniert wurde
        exists(ctx.db.select({ id: requests.id }).from(requests).where(and(eq(requests.id, req.id), isOpen))),
      ),
    )
    .returning();
  if (!rejected.length) throw new UserError("Keine offenen Vorschläge");
  await notifyOther(ctx, req, user, `${user.name} hat die Vorschläge abgelehnt`, undefined, true);
}

/**
 * Handwerker bewertet einmalig die Dringlichkeit der Anfrage – jederzeit, auch ohne Annahme
 * oder nach Storno (gerade übertriebene Notfälle nimmt er oft nicht an). Mail an den Kunden, ggf. mit Sperrhinweis.
 */
export async function rateUrgency(ctx: Ctx, user: User, requestId: number, rating: unknown) {
  const r = z.enum(RATINGS).parse(rating);
  const req = participant(await loadRequest(ctx.db, requestId), user);
  if (req.craftsmanId !== user.id) deny();
  const [row] = await ctx.db
    .update(requests)
    .set({ urgencyRating: r, ratedAt: new Date() })
    .where(and(eq(requests.id, req.id), isNull(requests.urgencyRating)))
    .returning();
  if (!row) throw new UserError("Bereits bewertet");
  const { locked } = await standingOf(ctx, req.customerId);
  await notifyOther(ctx, req, user, `Deine Dringlichkeitsangabe wurde bewertet: ${RATING_LABELS[r]}`, locked ? LOCK_HINT : undefined);
}

const Reason = z.string("Begründung fehlt").trim().min(1, "Begründung fehlt").max(500, "Begründung zu lang (max. 500 Zeichen)");

/** Kunde legt einmal Einspruch gegen eine Bewertung als (stark) übertrieben ein – bis zur Entscheidung, höchstens 7 Tage, zählt sie nicht. */
export async function appealRating(ctx: Ctx, user: User, requestId: number, reason: unknown, now = new Date()) {
  const text = Reason.parse(reason);
  const req = participant(await loadRequest(ctx.db, requestId), user);
  if (req.customerId !== user.id) deny();
  if (!req.urgencyRating || !APPEALABLE.includes(req.urgencyRating))
    throw new UserError("Einspruch nur gegen eine Bewertung als übertrieben möglich");
  if (req.craftsman.deletedAt) throw new UserError("Einspruch nicht mehr möglich – das Handwerkerkonto wurde gelöscht");
  const [row] = await ctx.db
    .update(requests)
    .set({ appeal: "offen", appealReason: text, appealedAt: now })
    .where(and(eq(requests.id, req.id), isNull(requests.appeal)))
    .returning();
  if (!row) throw new UserError("Einspruch wurde bereits eingelegt");
  const deadline = formatLocal(appealDeadline(now));
  await notifyOther(ctx, req, user, `Einspruch von ${user.name} gegen deine Bewertung`,
    `Begründung: ${text}\n\nBitte entscheide bis ${deadline} – danach zählt die Bewertung wieder (entscheiden kannst du auch später noch).`);
}

/** Handwerker entscheidet über einen offenen Einspruch: Bewertung zurücknehmen oder bestätigen. Mail an den Kunden. */
export async function decideAppeal(ctx: Ctx, user: User, requestId: number, decision: unknown) {
  const d = z.enum(["zurueckgenommen", "bestaetigt"]).parse(decision);
  const req = participant(await loadRequest(ctx.db, requestId), user);
  if (req.craftsmanId !== user.id) deny();
  const [row] = await ctx.db
    .update(requests)
    .set({ appeal: d })
    .where(and(eq(requests.id, req.id), eq(requests.appeal, "offen")))
    .returning();
  if (!row) throw new UserError("Kein offener Einspruch");
  const { locked } = await standingOf(ctx, req.customerId);
  const subject =
    d === "zurueckgenommen"
      ? `Einspruch erfolgreich: ${user.name} hat die Bewertung zurückgenommen`
      : `Einspruch abgelehnt: ${user.name} hält die Bewertung aufrecht`;
  await notifyOther(ctx, req, user, subject, locked ? LOCK_HINT : undefined);
}

/**
 * Fristablauf: Mail an beide Seiten, sobald ein offener Einspruch 7 Tage alt ist (die Bewertung zählt dann wieder).
 * Einmal je Einspruch (appealNotifiedAt); läuft per Timer in src/instrumentation.ts. Liefert die Zahl der Einsprüche.
 */
export async function notifyExpiredAppeals(ctx: Ctx, now = new Date()) {
  const due = await ctx.db.query.requests.findMany({
    where: and(
      eq(requests.appeal, "offen"),
      isNull(requests.appealNotifiedAt),
      lte(requests.appealedAt, appealCutoff(now)), // dieselbe Grenze wie ratingCounts
    ),
    with: { customer: true, craftsman: true },
  });
  let done = 0;
  for (const req of due) {
    // bedingt = atomar: laufen zwei Jobs gleichzeitig, bekommt nur einer den Zuschlag
    const [claimed] = await ctx.db
      .update(requests)
      .set({ appealNotifiedAt: now })
      .where(and(eq(requests.id, req.id), eq(requests.appeal, "offen"), isNull(requests.appealNotifiedAt)))
      .returning();
    if (!claimed) continue;
    done++;
    const locked = !req.customer.deletedAt && (await standingOf(ctx, req.customerId, now)).locked; // gelöschter Kunde bekommt keine Mail
    const rating = req.urgencyRating ? RATING_LABELS[req.urgencyRating] : "";
    const subject = "Einspruchsfrist abgelaufen – die Bewertung zählt wieder";
    // „user“ ist hier die jeweils andere Seite: notifyOther schreibt an den Rest der Anfrage
    await notifyOther(ctx, req, req.craftsman, subject,
      `${req.craftsman.name} hat über deinen Einspruch nicht innerhalb von 7 Tagen entschieden. Die Bewertung „${rating}“ zählt deshalb wieder.` +
        (locked ? `\n\n${LOCK_HINT}` : ""));
    await notifyOther(ctx, req, req.customer, subject,
      `Du hast den Einspruch von ${req.customer.name} nicht innerhalb von 7 Tagen entschieden. Die Bewertung „${rating}“ zählt deshalb wieder. ` +
        "Du kannst sie weiterhin zurücknehmen oder bestätigen.");
  }
  return done;
}

/** Darf der Kunde stornieren? Unbestätigt jederzeit, bestätigt nur bis 24 h vor Beginn des gewählten Vorschlags. */
export function canCancel(
  r: { cancelledAt: Date | null; chosenOptionId: number | null; options: { id: number; start: Date }[] },
  now = new Date(),
) {
  if (r.cancelledAt) return false;
  if (!r.chosenOptionId) return true;
  const chosen = r.options.find((o) => o.id === r.chosenOptionId);
  return !!chosen && chosen.start.getTime() - now.getTime() >= DAY;
}

/**
 * Erledigt = storniert oder der Termin ist vorbei, und dieser User hat nichts mehr zu entscheiden: kein offener oder noch
 * möglicher Einspruch, keine fehlende Bewertung einer dringenden Anfrage oder eines gesperrten Kunden (`locked`; ein 👍
 * hebt die Sperre auf). Erledigte Karten sind eingeklappt.
 */
export function isDone(
  r: Pick<typeof requests.$inferSelect, "cancelledAt" | "chosenOptionId" | "craftsmanId" | "urgency" | "urgencyRating" | "appeal"> &
    { options: { id: number; end: Date }[]; craftsman: { deletedAt: Date | null } },
  userId: number,
  now = new Date(),
  locked = false,
) {
  const over = r.options.some((o) => o.id === r.chosenOptionId && o.end <= now);
  if (!r.cancelledAt && !over) return false;
  if (r.appeal === "offen") return false;
  return userId === r.craftsmanId
    ? !((locked || RESTRICTED.includes(r.urgency)) && !r.urgencyRating)
    : !(r.urgencyRating && APPEALABLE.includes(r.urgencyRating) && !r.appeal && !r.craftsman.deletedAt);
}

/** Kunde storniert seine Anfrage (bzw. zieht sie zurück) – Mail an den Handwerker. */
export async function cancelRequest(ctx: Ctx, user: User, requestId: number, now = new Date()) {
  const req = participant(await loadRequest(ctx.db, requestId), user);
  if (req.customerId !== user.id) deny();
  if (req.cancelledAt) throw new UserError("Anfrage wurde bereits storniert");
  const opts = await ctx.db.query.options.findMany({ where: eq(options.requestId, req.id) });
  if (!canCancel({ ...req, options: opts }, now)) throw new UserError("Stornierung nur bis 24 h vor dem Termin möglich");
  // Bedingt auf den geprüften Stand: nicht doppelt und nicht, falls inzwischen (kurzfristig) bestätigt wurde.
  const [row] = await ctx.db
    .update(requests)
    .set({ cancelledAt: now })
    .where(
      and(
        eq(requests.id, req.id),
        isNull(requests.cancelledAt),
        req.chosenOptionId ? eq(requests.chosenOptionId, req.chosenOptionId) : isNull(requests.chosenOptionId),
      ),
    )
    .returning();
  if (!row) throw new UserError("Anfrage wurde inzwischen geändert – bitte neu laden");
  await notifyOther(ctx, req, user, `Anfrage storniert von ${user.name}`);
  return row;
}

/** Ein Foto – nur für Kunde und Handwerker der Anfrage. Mit `requestId` (Antwort-Link) nur aus dieser Anfrage. */
export async function loadImage(ctx: Ctx, user: User, id: number, requestId?: number) {
  validId(id);
  const img = await ctx.db.query.images.findFirst({ where: eq(images.id, id), with: { request: true } });
  if (!img || (img.request.customerId !== user.id && img.request.craftsmanId !== user.id)) deny();
  if (requestId !== undefined && img.requestId !== requestId) deny();
  return img;
}

// Alles, was eine Anfragekarte zeigt – von den beiden Seiten nichts Persönliches darüber hinaus
const card = {
  customer: { columns: { id: true, name: true } },
  craftsman: { columns: { id: true, name: true, deletedAt: true, maxPerDay: true } },
  options: { orderBy: options.start },
  images: { columns: { id: true } },
} as const;

/** Anfragen des Users – Seite `page` (ab 1) zu je PAGE_SIZE; `.more` = es gibt eine nächste Seite.
 *  Zuerst die, bei denen er am Zug ist, dann die übrigen offenen, dann der Rest; jeweils neueste zuerst. */
export function listRequests(ctx: Ctx, user: User, page = 1, now = new Date()) {
  return paged(page, (limit, offset) =>
    ctx.db.query.requests.findMany({
      where: mine(user),
      with: card,
      orderBy: [desc(myTurn(ctx, user, now)), desc(isOpen), desc(requests.id)],
      limit,
      offset,
    }),
  );
}
export type RequestCard = Awaited<ReturnType<typeof listRequests>>[number];

/** Eine Anfrage, wie listRequests sie liefert – nur für Beteiligte. */
export async function getRequest(ctx: Ctx, user: User, id: number): Promise<RequestCard> {
  validId(id);
  return participant(await ctx.db.query.requests.findFirst({ where: eq(requests.id, id), with: card }), user);
}
