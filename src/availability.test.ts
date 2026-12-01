import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { findCraftsman, findCraftsmen, listTrades, setNotfall, PAGE_SIZE } from "./availability";
import { addEntry } from "./calendar";
import type { Ctx } from "./context";
import { users } from "./db/schema";
import type { User } from "./requests";
import { testCtx } from "./test-ctx";
import { parseLocal as t } from "./time";

const now = t("2030-01-04T10:00"); // Freitag, frühester Halbtag: Mo 7.1. vormittags
let ctx: Ctx, kunde: User, a: User, b: User, c: User;

beforeEach(async () => {
  ({ ctx } = await testCtx());
  [kunde, a, b, c] = await ctx.db
    .insert(users)
    .values([
      { name: "K", email: "k@x.de", role: "kunde" },
      { name: "A", email: "a@x.de", role: "handwerker", trade: "Maler" },
      { name: "B", email: "b@x.de", role: "handwerker", trade: "Maler", notfall: true },
      { name: "C", email: "c@x.de", role: "handwerker", trade: "Elektro" },
    ])
    .returning();
});
const blocker = (u: User, start: string, end: string) => addEntry(ctx, u, { kind: "blocker", start, end, title: "Kur in Bad Geheim" });
const search = async (page?: number) => findCraftsmen(ctx, {}, page, now);

it("nur Handwerker stellen ein, ob sie Notfälle annehmen", async () => {
  await setNotfall(ctx, a, true);
  expect((await ctx.db.query.users.findFirst({ where: eq(users.id, a.id) }))!.notfall).toBe(true);
  await setNotfall(ctx, a, false);
  expect((await findCraftsmen(ctx, { notfall: true })).map((x) => x.name)).toEqual(["B"]);
  await expect(setNotfall(ctx, kunde, true)).rejects.toThrow("Nicht erlaubt");
});

it("„frei ab“ ergibt sich aus dem Kalender: früheste zuerst, Gleichstand nach Name, Ausgebuchte zuletzt", async () => {
  expect((await search()).map((x) => x.name)).toEqual(["A", "B", "C"]);
  await blocker(a, "2030-01-04T00:00", "2030-02-15T00:00"); // ausgebucht
  await blocker(b, "2030-01-07T08:00", "2030-01-07T12:00"); // erst nachmittags
  const found = await search();
  expect(found.map((x) => x.name)).toEqual(["C", "B", "A"]);
  expect(found[0].nextFree).toMatchObject({ day: "2030-01-07", part: "vormittag" });
  expect(found[1].nextFree).toMatchObject({ day: "2030-01-07", part: "nachmittag" });
  expect(found[2].nextFree).toBeNull();
  expect(JSON.stringify(found)).not.toContain("Geheim"); // private Kalenderdaten erscheinen nicht
});

it("volle Tage (Termine pro Tag) werden übersprungen", async () => {
  await ctx.db.update(users).set({ maxPerDay: 1 }).where(eq(users.id, a.id));
  await addEntry(ctx, a, { kind: "extern", start: "2030-01-07T16:00", end: "2030-01-07T17:00" });
  expect((await search()).find((x) => x.id === a.id)!.nextFree!.day).toBe("2030-01-08");
});

it("erst sortieren, dann blättern: der am frühesten Freie steht auf Seite 1", async () => {
  await ctx.db.insert(users).values(
    Array.from({ length: PAGE_SIZE }, (_, i) => ({ name: `M${i}`, email: `m${i}@x.de`, role: "handwerker" as const })),
  );
  const [z] = await ctx.db.insert(users).values({ name: "Z", email: "z@x.de", role: "handwerker" }).returning();
  expect((await search(1)).map((x) => x.name)).not.toContain("Z");
  for (const u of (await ctx.db.select().from(users)).filter((x) => x.role === "handwerker" && x.id !== z.id))
    await blocker(u, "2030-01-07T00:00", "2030-01-09T00:00");
  const p1 = await search(1);
  expect([p1[0].name, p1.length, p1.more]).toEqual(["Z", PAGE_SIZE, true]);
  expect((await search(2)).length).toBe(4);
});

it("gelöschte Konten und Kunden kann man weder finden noch anfragen, Gewerke kommen einmal vor", async () => {
  expect(await listTrades(ctx)).toEqual(["Elektro", "Maler"]);
  await ctx.db.update(users).set({ deletedAt: now }).where(eq(users.id, c.id));
  expect(await listTrades(ctx)).toEqual(["Maler"]);
  expect(await findCraftsman(ctx, a.id)).toMatchObject({ name: "A" });
  expect(await findCraftsman(ctx, c.id)).toBeUndefined();
  expect(await findCraftsman(ctx, kunde.id)).toBeUndefined();
});
