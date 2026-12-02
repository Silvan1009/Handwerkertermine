import { and, eq, exists, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Ctx } from "./context";
import { calendarEntries, images, options, requests, users } from "./db/schema";
import { UserError } from "./errors";
import type { User } from "./requests";

export const DELETED_NAME = "Gelöschtes Konto";
const Confirm = z.object({ confirm: z.literal("LÖSCHEN", "Zur Bestätigung bitte LÖSCHEN eintippen") });

/**
 * Konto löschen = anonymisieren (Zeile bleibt, damit vergangene Termine beim Gegenüber erhalten bleiben).
 * Offene und künftige Anfragen werden storniert (Mail an die Gegenseite), Kunde: Fotos weg, Texte „(gelöscht)“;
 * Handwerker: Kalender weg, Inserat weg. Der phoneHash bleibt – der Bewertungsstand hängt an der Nummer.
 * Offene Einsprüche enden: Löscht der Kunde, bleibt die Bewertung; löscht der Handwerker, kann niemand mehr entscheiden.
 * Danach sind alle Sitzungen ungültig und die E-Mail-Adresse ist frei.
 */
export async function deleteAccount(ctx: Ctx, user: User, input: unknown, now = new Date()) {
  Confirm.parse(input);
  if (user.deletedAt) throw new UserError("Konto ist bereits gelöscht");
  const isKunde = user.role === "kunde";
  const mine = eq(isKunde ? requests.customerId : requests.craftsmanId, user.id);
  const future = ctx.db.select().from(options).where(and(eq(options.id, requests.chosenOptionId), gt(options.start, now)));
  // `user` kann veraltet sein: Alles gilt nur, solange das Konto in der Datenbank noch besteht. Darum wird es zuletzt anonymisiert.
  const alive = and(eq(users.id, user.id), isNull(users.deletedAt))!;
  const stillThere = exists(ctx.db.select({ id: users.id }).from(users).where(alive));
  const cancel = ctx.db
    .update(requests)
    .set({ cancelledAt: now })
    .where(and(mine, stillThere, isNull(requests.cancelledAt), or(isNull(requests.chosenOptionId), exists(future))))
    .returning();
  const endAppeals = ctx.db
    .update(requests)
    .set({ appeal: isKunde ? "bestaetigt" : "zurueckgenommen" })
    .where(and(mine, stillThere, eq(requests.appeal, "offen")));
  const anonymize = ctx.db
    .update(users)
    .set({
      name: DELETED_NAME, email: `geloescht-${user.id}@invalid`, trade: null, plz: null, ort: null, pricing: null,
      maxPerDay: null, notfall: false, phoneHint: null, deletedAt: now,
      sessionVersion: sql`${users.sessionVersion} + 1`, // beendet alle Sitzungen
    })
    .where(alive)
    .returning();
  const content = isKunde
    ? [
        ctx.db.delete(images).where(and(stillThere, inArray(images.requestId, ctx.db.select({ id: requests.id }).from(requests).where(mine)))),
        ctx.db
          .update(requests)
          .set({ description: "(gelöscht)", appealReason: sql`iif(${requests.appealReason} is null, null, '(gelöscht)')` })
          .where(and(mine, stillThere)),
      ]
    : [ctx.db.delete(calendarEntries).where(and(eq(calendarEntries.craftsmanId, user.id), stillThere))];
  // Eine Batch-Anweisung = atomar: entweder alles oder nichts.
  const results = await ctx.db.batch([cancel, endAppeals, ...content, anonymize]);
  const cancelled = results[0] as Awaited<typeof cancel>;
  if (!(results.at(-1) as unknown[]).length) throw new UserError("Konto ist bereits gelöscht");
  // Mail an die Gegenseite (deren Adresse bleibt unverändert). Ein Mailfehler kippt die Löschung nicht.
  const others = cancelled.length
    ? await ctx.db.query.users.findMany({ where: inArray(users.id, cancelled.map((r) => (isKunde ? r.craftsmanId : r.customerId))) })
    : [];
  const subject = `Anfrage storniert: ${isKunde ? "Kunde" : "Handwerker"} hat sein Konto gelöscht`;
  for (const r of cancelled) {
    const other = others.find((u) => u.id === (isKunde ? r.craftsmanId : r.customerId))!;
    if (other.deletedAt) continue;
    try {
      await ctx.send(other.email, subject, `${subject}\n\nAnfrage: ${r.description}\n\n${ctx.appUrl}`);
    } catch (e) {
      console.error("Mailversand fehlgeschlagen", e);
    }
  }
  return cancelled;
}
