import { beforeEach, describe, expect, it } from "vitest";
import { addEntry, assertBookable, calendarItems, conflict, type CalendarItem } from "./calendar";
import type { Ctx } from "./context";
import { users } from "./db/schema";
import type { User } from "./requests";
import { freeHalves, freeStarts, halfDays, ownDays } from "./slots";
import { testCtx } from "./test-ctx";
import { dayKey, dayRange, formatRange, parseLocal as t } from "./time";

const now = t("2030-01-04T10:30"); // Freitag
const item = (kind: "extern" | "blocker", start: string, end: string): CalendarItem =>
  ({ kind, start: t(start), end: t(end), title: "privat", entryId: 1 });
const hours = (ds: Date[]) => ds.map((d) => d.toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }));

describe("halfDays: wählbare Wunschzeiten", () => {
  it("Mo–Fr, von morgen bis Tag 21, vormittags 8–12 und nachmittags 12–18 Uhr, mit Dringlichkeit", () => {
    const halves = halfDays(now);
    expect(halves).toHaveLength(30); // 3 Wochen à 5 Tage à 2 Halbtage
    expect(halves[0]).toEqual({ day: "2030-01-07", part: "vormittag", start: t("2030-01-07T08:00"), end: t("2030-01-07T12:00"), urgency: "kurzfristig" });
    expect(halves[1]).toMatchObject({ part: "nachmittag", start: t("2030-01-07T12:00"), end: t("2030-01-07T18:00") });
    expect(halves.at(-1)!.day).toBe("2030-01-25"); // Tag 21
    expect(new Set(halves.map((h) => new Date(`${h.day}T12:00Z`).getUTCDay()))).toEqual(new Set([1, 2, 3, 4, 5]));
    expect(halves.find((h) => h.day === "2030-01-08")!.urgency).toBe("normal");
    expect(halves.find((h) => h.day === "2030-01-15")!.urgency).toBe("spaet");
  });

  it("richtet sich nach dem Berliner Tag und überlebt die Sommerzeit", () => {
    expect(halfDays(t("2030-01-07T00:15"))[0].day).toBe("2030-01-08"); // in UTC noch der 6.
    const umstellung = halfDays(t("2030-03-27T23:30")); // Umstellung am 31.3.2030
    expect(umstellung.find((h) => h.day === "2030-03-29")!.start.toISOString()).toBe("2030-03-29T07:00:00.000Z");
    expect(umstellung.find((h) => h.day === "2030-04-01")!.start.toISOString()).toBe("2030-04-01T06:00:00.000Z");
    expect(new Set(umstellung.map((h) => `${h.day}${h.part}`)).size).toBe(umstellung.length);
  });
});

describe("freeStarts", () => {
  const [from, to] = [t("2030-01-07T08:00"), t("2030-01-07T12:00")];
  const free = (items: CalendarItem[], minutes: number, max: number | null = null, limit?: number) =>
    hours(freeStarts({ items, max }, from, to, minutes, now, limit));

  it("volle Stunden, der ganze Termin passt hinein", () => {
    expect(free([], 60)).toEqual(["08:00", "09:00", "10:00", "11:00"]);
    expect(free([], 120)).toEqual(["08:00", "09:00", "10:00"]);
    expect(free([], 240)).toEqual(["08:00"]);
    expect(free([], 60, null, 2)).toEqual(["08:00", "09:00"]);
  });

  it("lässt Blocker, andere Termine und volle Tage aus", () => {
    expect(free([item("blocker", "2030-01-07T09:30", "2030-01-07T10:00")], 60)).toEqual(["08:00", "10:00", "11:00"]);
    expect(free([item("extern", "2030-01-07T08:00", "2030-01-07T10:00")], 120)).toEqual(["10:00"]);
    expect(free([item("extern", "2030-01-07T15:00", "2030-01-07T16:00")], 60, 1)).toEqual([]);
    expect(free([item("blocker", "2030-01-07T15:00", "2030-01-07T16:00")], 60, 1)).toHaveLength(4); // Blocker zählen nicht als Termin
  });

  it("nur künftige Startzeiten, angebrochene Stunden werden aufgerundet", () => {
    const at = (a: string, b: string, n = now) => hours(freeStarts({ items: [], max: null }, t(a), t(b), 60, n));
    expect(at("2030-01-04T08:00", "2030-01-04T14:00")).toEqual(["11:00", "12:00", "13:00"]);
    expect(at("2030-01-04T10:00", "2030-01-04T12:00", t("2030-01-04T10:00"))).toEqual(["11:00"]); // „jetzt“ ist nicht künftig
  });

  it("beginnt das Fenster nicht zur vollen Stunde, ist auch sein Beginn wählbar", () => {
    const at = (a: string, b: string, minutes: number, n = now) => hours(freeStarts({ items: [], max: null }, t(a), t(b), minutes, n));
    expect(at("2030-01-07T13:30", "2030-01-07T15:30", 60)).toEqual(["13:30", "14:00"]);
    expect(at("2030-01-07T13:30", "2030-01-07T15:30", 120)).toEqual(["13:30"]);
    expect(at("2030-01-07T08:30", "2030-01-07T09:30", 60)).toEqual(["08:30"]);
    expect(at("2030-01-07T08:30", "2030-01-07T11:00", 60, t("2030-01-07T08:45"))).toEqual(["09:00", "10:00"]); // schon begonnen
  });
});

it("ownDays: jeder Tag ab morgen, auch Wochenenden, mit derselben Dringlichkeit wie beim Absenden", () => {
  const days = ownDays(now);
  expect(days).toHaveLength(60);
  expect(days[0]).toEqual({ day: "2030-01-05", urgency: "kurzfristig" }); // Samstag
  expect(days.map((d) => d.urgency)).toEqual([...Array(3).fill("kurzfristig"), ...Array(7).fill("normal"), ...Array(50).fill("spaet")]);
});

describe("freeHalves", () => {
  it("frei, sobald eine Stunde frei ist – und verrät sonst nichts", () => {
    const items = [item("blocker", "2030-01-07T08:00", "2030-01-07T11:00"), item("blocker", "2030-01-07T12:00", "2030-01-07T17:30")];
    const halves = freeHalves({ items, max: null }, now);
    expect([halves[0].free, halves[1].free]).toEqual([true, false]);
    expect(JSON.stringify(halves)).not.toContain("privat");
    expect(Object.keys(halves[0]).sort()).toEqual(["day", "end", "free", "part", "start", "urgency"]);
  });
});

describe("Vorschläge und Prüfung nutzen dieselbe Regel", () => {
  let ctx: Ctx, hw: User;
  beforeEach(async () => {
    ({ ctx } = await testCtx());
    [hw] = await ctx.db.insert(users).values({ name: "H", email: "h@x.de", role: "handwerker", maxPerDay: 2 }).returning();
  });

  it("freeStarts bietet genau das an, was assertBookable erlaubt", async () => {
    const add = (kind: string, start: string, end: string) => addEntry(ctx, hw, { kind, start, end });
    await add("blocker", "2030-01-07T09:00", "2030-01-07T10:00");
    await add("extern", "2030-01-07T13:00", "2030-01-07T14:30");
    await add("extern", "2030-01-08T08:00", "2030-01-08T09:00");
    await add("extern", "2030-01-08T10:00", "2030-01-08T11:00"); // Tag voll
    const [from] = dayRange("2030-01-07"), [, to] = dayRange("2030-01-09");
    const items = await calendarItems(ctx, hw.id, from, to);
    for (const minutes of [60, 120, 240]) {
      const offered = new Set(freeStarts({ items, max: 2 }, from, to, minutes, now).map((d) => d.getTime()));
      expect(offered.size).toBeGreaterThan(0);
      for (let s = from.getTime(); s + minutes * 60_000 <= to.getTime(); s += 3_600_000) {
        const [start, end] = [new Date(s), new Date(s + minutes * 60_000)];
        const ok = await assertBookable(ctx, hw.id, start, end, hw).then(() => true, () => false);
        expect(ok, `${start.toISOString()} ${minutes} min`).toBe(offered.has(s));
        expect(conflict({ items, max: 2 }, start, end) === null).toBe(ok);
      }
      expect([...offered].some((s) => dayKey(new Date(s)) === "2030-01-08")).toBe(false);
    }
  });
});

it("formatRange: am selben Tag nur einmal das Datum", () => {
  expect(formatRange(t("2030-01-07T08:00"), t("2030-01-07T10:00"))).toBe("Mo., 07.01., 08:00 – 10:00");
  expect(formatRange(t("2030-01-07T22:00"), t("2030-01-08T01:00"))).toBe("Mo., 07.01., 22:00 – Di., 08.01., 01:00");
});
