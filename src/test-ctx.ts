import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import type { Ctx } from "./context";
import { createDb } from "./db";
import { options, type Category } from "./db/schema";
import { createLimiter } from "./ratelimit";
import { chooseOption as choose, proposeOptions, type User } from "./requests";
import { addDays, dayKey, parseLocal } from "./time";

/** Frischer Ctx mit In-Memory-DB, Mail-Postfach und SMS-Postfach zum Nachschauen. */
export async function testCtx() {
  const db = createDb(":memory:");
  await migrate(db, { migrationsFolder: "drizzle" });
  const mails: { to: string; subject: string; text: string }[] = [];
  const sms: { to: string; text: string }[] = [];
  const ctx: Ctx = {
    db,
    appUrl: "http://app",
    secret: "test",
    phoneSecret: "test-phone",
    limit: createLimiter(),
    send: async (to, subject, text) => void mails.push({ to, subject, text }),
    sms: async (to, text) => void sms.push({ to, text }),
  };
  return { ctx, mails, sms };
}

/** Eingabe für createRequest, aus der sich genau diese Dringlichkeit ergibt. */
export function wunsch(urgency: Category, now = new Date()) {
  if (urgency === "notfall") return { notfall: true };
  const day = addDays(dayKey(now), { kurzfristig: 2, normal: 7, spaet: 15 }[urgency]);
  return { zeiten: [{ start: parseLocal(`${day}T08:00`), end: parseLocal(`${day}T12:00`) }] };
}

/** Ein einzelner Vorschlag über proposeOptions. */
export async function proposeOption(ctx: Ctx, user: User, { requestId, ...zeit }: { requestId: number; kind: string; start: unknown; end: unknown }, now?: Date) {
  return (await proposeOptions(ctx, user, { requestId, zeiten: [zeit] }, now))[0];
}

/** Annehmen mit der zum Vorschlag gehörenden Anfrage (dass beides zusammenpassen muss, prüft requests.test.ts). */
export async function chooseOption(ctx: Ctx, user: User, optionId: number) {
  const o = await ctx.db.query.options.findFirst({ where: eq(options.id, optionId) });
  return choose(ctx, user, o?.requestId ?? 0, optionId);
}
