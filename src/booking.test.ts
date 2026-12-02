import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { addEntry, setMaxPerDay } from "./calendar";
import type { Ctx } from "./context";
import { requests, users } from "./db/schema";
import { cancelRequest, createRequest, pickTime, type User } from "./requests";
import { chooseOption, proposeOption, testCtx, wunsch } from "./test-ctx";

const now = new Date(2030, 0, 1);
let ctx: Ctx;
let kunde: User, andererKunde: User, handwerker: User;

beforeEach(async () => {
  ({ ctx } = await testCtx());
  [kunde, andererKunde, handwerker] = await ctx.db
    .insert(users)
    .values([
      { name: "K1", email: "k1@x.de", role: "kunde" },
      { name: "K2", email: "k2@x.de", role: "kunde" },
      { name: "H1", email: "h1@x.de", role: "handwerker", pricing: { erstkunde: { mode: "absolut", value: -2000 } } },
    ])
    .returning();
});

const anfrage = (k = kunde) => createRequest(ctx, k, { craftsmanId: handwerker.id, description: "Wasserhahn tropft", ...wunsch("normal") });
/** Vorschlag des Handwerkers am 7.1.2030 von h bis h+2 Uhr. */
const vorschlag = (requestId: number, h: number) =>
  proposeOption(ctx, handwerker, { requestId, kind: "termin", start: new Date(2030, 0, 7, h), end: new Date(2030, 0, 7, h + 2) }, now);
const bestaetigte = async () => (await ctx.db.select().from(requests)).filter((r) => r.chosenOptionId && !r.cancelledAt);
const kinds = (r: { conditions: { kind: string }[] }) => r.conditions.map((c) => c.kind);
const conditionsOf = async (id: number) => kinds((await ctx.db.query.requests.findFirst({ where: eq(requests.id, id) }))!);

describe("Doppelbuchung", () => {
  it("gleichzeitige Annahmen überschneidender Vorschläge: genau eine gewinnt", async () => {
    const [r1, r2] = [await anfrage(), await anfrage(andererKunde)];
    const [o1, o2] = [await vorschlag(r1.id, 8), await vorschlag(r2.id, 9)]; // 8–10 und 9–11 überschneiden sich
    const results = await Promise.allSettled([chooseOption(ctx, kunde, o1.id), chooseOption(ctx, andererKunde, o2.id)]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { message: "Dieser Zeitraum ist nicht frei" } });
    expect(await bestaetigte()).toHaveLength(1);
  });

  it("nicht überschneidende und stornierte Termine blockieren nicht", async () => {
    const [r1, r2] = [await anfrage(), await anfrage(andererKunde)];
    const [o1, o2] = [await vorschlag(r1.id, 8), await vorschlag(r2.id, 10)]; // 8–10 und 10–12: direkt hintereinander
    const results = await Promise.allSettled([chooseOption(ctx, kunde, o1.id), chooseOption(ctx, andererKunde, o2.id)]);
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);

    await cancelRequest(ctx, kunde, r1.id, now);
    const r3 = await anfrage();
    await chooseOption(ctx, kunde, (await vorschlag(r3.id, 8)).id); // Platz des stornierten Termins ist wieder frei
    expect(await bestaetigte()).toHaveLength(2);
  });

  it.each([
    ["nur Termine aus der App", 1, false],
    ["mit externem Termin", 2, true],
  ])("Termine pro Tag gelten auch bei gleichzeitigen Annahmen (%s)", async (_, maxPerDay, extern) => {
    await setMaxPerDay(ctx, handwerker, { maxPerDay });
    if (extern) await addEntry(ctx, handwerker, { kind: "extern", start: new Date(2030, 0, 7, 11), end: new Date(2030, 0, 7, 12) });
    const [r1, r2] = [await anfrage(), await anfrage(andererKunde)];
    const [o1, o2] = [await vorschlag(r1.id, 8), await vorschlag(r2.id, 14)]; // überschneiden sich nicht
    const results = await Promise.allSettled([chooseOption(ctx, kunde, o1.id), chooseOption(ctx, andererKunde, o2.id)]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { message: "Dieser Zeitraum ist nicht frei" } });
    expect(await bestaetigte()).toHaveLength(1);
  });

  it("Termine pro Tag: Ein Termin am nächsten Tag oder in der Nacht davor zählt nicht mit", async () => {
    await setMaxPerDay(ctx, handwerker, { maxPerDay: 1 });
    await addEntry(ctx, handwerker, { kind: "extern", start: "2030-01-06T23:00", end: "2030-01-07T01:00" });
    await addEntry(ctx, handwerker, { kind: "extern", start: "2030-01-08T00:00", end: "2030-01-08T01:00" });
    const r = await anfrage();
    await chooseOption(ctx, kunde, (await vorschlag(r.id, 8)).id);
    expect(await bestaetigte()).toHaveLength(1);
  });

  it.each(["chooseOption", "pickTime"])("%s: Ein Kalendereintrag, der während der Annahme dazukommt, verhindert den Termin", async (weg) => {
    // Trigger halten fest, was zuerst in der Datenbank stand
    await ctx.db.run(sql`create table ablauf (id integer primary key, was text)`);
    await ctx.db.run(sql`create trigger a after insert on calendar_entries begin insert into ablauf (was) values ('eintrag'); end`);
    await ctx.db.run(sql`create trigger b after update of chosenOptionId on requests begin insert into ablauf (was) values ('termin'); end`);
    ctx.limit = () => {};
    const gesehen = new Set<string>();
    for (let schritte = 0; schritte < 120; schritte++) {
      const tag = new Date(2030, 1, 1 + schritte);
      const um = (h: number) => new Date(tag.getFullYear(), tag.getMonth(), tag.getDate(), h);
      const r = await createRequest(ctx, kunde, { craftsmanId: handwerker.id, description: "x", zeiten: [{ start: um(8), end: um(12) }] }, [], now);
      const o = weg === "chooseOption" && (await proposeOption(ctx, handwerker, { requestId: r.id, kind: "termin", start: um(8), end: um(10) }, now));
      await ctx.db.run(sql`delete from ablauf`);
      const annahme = o ? chooseOption(ctx, kunde, o.id) : pickTime(ctx, handwerker, { requestId: r.id, start: um(8), minutes: 120 }, now);
      const eintrag = (async () => {
        for (let i = 0; i < schritte; i++) await Promise.resolve(); // jedes Mal einen Schritt später
        await addEntry(ctx, handwerker, { kind: schritte % 2 ? "blocker" : "extern", start: um(9), end: um(10) });
      })();
      await Promise.allSettled([annahme, eintrag]);
      const ablauf = await ctx.db.all<{ was: string }>(sql`select was from ablauf order by id`);
      gesehen.add(ablauf.map((x) => x.was).join(" → "));
    }
    expect([...gesehen].sort()).toEqual(["eintrag", "termin → eintrag"]); // nie „eintrag → termin“
  });
});

describe("Erstkundenrabatt", () => {
  it("stornierte Aufträge zählen nicht als früherer Auftrag", async () => {
    const r1 = await anfrage();
    await chooseOption(ctx, kunde, (await vorschlag(r1.id, 8)).id);
    expect(kinds(await anfrage())).toEqual([]); // bestätigt → kein Erstkunde mehr
    await cancelRequest(ctx, kunde, r1.id, now);
    expect(kinds(await anfrage())).toEqual(["erstkunde"]);
  });

  it("parallele Anfragen: nach Annahme der ersten verliert die zweite bei ihrer Annahme den Rabatt", async () => {
    const [r1, r2] = [await anfrage(), await anfrage()];
    expect([kinds(r1), kinds(r2)]).toEqual([["erstkunde"], ["erstkunde"]]);
    expect(kinds(await chooseOption(ctx, kunde, (await vorschlag(r1.id, 8)).id))).toEqual(["erstkunde"]);
    expect(kinds(await chooseOption(ctx, kunde, (await vorschlag(r2.id, 13)).id))).toEqual([]);
    expect(await conditionsOf(r1.id)).toEqual(["erstkunde"]);
    expect(await conditionsOf(r2.id)).toEqual([]);
  });

  it("gleichzeitige Annahmen: der Rabatt gilt genau einmal", async () => {
    const [r1, r2] = [await anfrage(), await anfrage()];
    const [o1, o2] = [await vorschlag(r1.id, 8), await vorschlag(r2.id, 13)];
    await Promise.all([chooseOption(ctx, kunde, o1.id), chooseOption(ctx, kunde, o2.id)]);
    expect([...(await conditionsOf(r1.id)), ...(await conditionsOf(r2.id))]).toEqual(["erstkunde"]);
  });

  it("andere Kunden und stornierte Aufträge nehmen den Rabatt bei der Annahme nicht weg", async () => {
    const [r1, r2, fremd] = [await anfrage(), await anfrage(), await anfrage(andererKunde)];
    await chooseOption(ctx, andererKunde, (await vorschlag(fremd.id, 6)).id);
    await chooseOption(ctx, kunde, (await vorschlag(r1.id, 8)).id);
    await cancelRequest(ctx, kunde, r1.id, now);
    expect(kinds(await chooseOption(ctx, kunde, (await vorschlag(r2.id, 13)).id))).toEqual(["erstkunde"]);
  });
});
