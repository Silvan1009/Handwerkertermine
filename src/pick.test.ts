import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { sign } from "./accounts";
import { addEntry, deleteEntry } from "./calendar";
import type { Ctx } from "./context";
import { images, options, requests, users } from "./db/schema";
import { deleteAccount } from "./deletion";
import { DAY } from "./ratelimit";
import {
  answerUrl, cancelRequest, chooseOption, countMyTurn, createRequest, getRequest, listRequests, loadImage, openAnswer, pickTime,
  proposeOptions, rejectOptions, turnOf, type User,
} from "./requests";
import { cardTimes, lastDuration } from "./slots";
import { testCtx } from "./test-ctx";
import { parseLocal as t } from "./time";

const now = t("2030-01-04T10:00"); // Freitag
/** `length` Bytes, die mit der PNG-Kennung beginnen (der Inhalt wird geprüft). */
const png = (length: number) => Uint8Array.from({ length: Math.max(length, 8) }, (_, i) => [137, 80, 78, 71, 13, 10, 26, 10][i] ?? 0);
const mo = (time: string) => t(`2030-01-07T${time}`);
const VORMITTAG = { start: mo("08:00"), end: mo("12:00") };
const NACHMITTAG = { start: mo("12:00"), end: mo("18:00") };

let ctx: Ctx, mails: Awaited<ReturnType<typeof testCtx>>["mails"];
let kunde: User, andererKunde: User, hw: User, andererHw: User;

beforeEach(async () => {
  ({ ctx, mails } = await testCtx());
  [kunde, andererKunde, hw, andererHw] = await ctx.db
    .insert(users)
    .values([
      { name: "K1", email: "k1@x.de", role: "kunde", phoneHash: "k1" },
      { name: "K2", email: "k2@x.de", role: "kunde", phoneHash: "k2" },
      { name: "H1", email: "h1@x.de", role: "handwerker", notfall: true, pricing: { erstkunde: { mode: "absolut", value: -2000 } } },
      { name: "H2", email: "h2@x.de", role: "handwerker" },
    ])
    .returning();
});

const anfrage = (zeiten = [VORMITTAG], k = kunde) =>
  createRequest(ctx, k, { craftsmanId: hw.id, description: "Wasserhahn tropft", zeiten }, [], now);
const pick = (requestId: number, start: Date, minutes = 120, by = hw, at = now) => pickTime(ctx, by, { requestId, start, minutes }, at);
const termin = (start: string, end: string) => ({ kind: "termin", start: mo(start), end: mo(end) });
const propose = (by: User, requestId: number, ...zeiten: object[]) => proposeOptions(ctx, by, { requestId, zeiten }, now);
const termine = async () => (await ctx.db.select().from(options)).filter((o) => o.kind === "termin");
const blocker = (start: Date, end: Date) => addEntry(ctx, hw, { kind: "blocker", start, end, title: "Geheim" });

describe("Ein Tipp, und der Termin steht", () => {
  it("Uhrzeit in der Wunschzeit → sofort bestätigt, der Kunde bekommt Tag und Uhrzeit per Mail", async () => {
    const r = await anfrage([VORMITTAG, NACHMITTAG]);
    expect(mails[0].text).toContain("• Mo., 07.01., 08:00 – 12:00\n• Mo., 07.01., 12:00 – 18:00");
    await pick(r.id, mo("09:00"));
    const after = await getRequest(ctx, kunde, r.id);
    expect(after.options.find((o) => o.id === after.chosenOptionId)).toMatchObject({
      kind: "termin", start: mo("09:00"), end: mo("11:00"), proposedById: hw.id, rejected: false,
    });
    expect(after.options).toHaveLength(3);
    expect(mails).toHaveLength(2);
    expect(mails[1]).toMatchObject({ to: "k1@x.de", subject: "Termin bestätigt von H1" });
    expect(mails[1].text).toContain("Termin: Mo., 07.01., 09:00 – 11:00");
  });

  it("bis genau an die Ränder der Wunschzeit, aber nicht darüber hinaus und nicht über zwei Fenster", async () => {
    const r = await anfrage([VORMITTAG, NACHMITTAG]);
    const KEINE = "keiner offenen Wunschzeit";
    await expect(pick(r.id, mo("07:00"), 60)).rejects.toThrow(KEINE);
    await expect(pick(r.id, mo("17:00"), 120)).rejects.toThrow(KEINE);
    await expect(pick(r.id, mo("11:00"), 120)).rejects.toThrow(KEINE); // 11–13 Uhr liegt in beiden, aber in keinem ganz
    expect(await termine()).toHaveLength(0);
    await pick(r.id, mo("08:00"), 240);
    expect(await termine()).toHaveLength(1);
  });

  it("nur der Handwerker der Anfrage, nur erlaubte Dauer, nur künftige Zeiten", async () => {
    const r = await anfrage();
    for (const u of [kunde, andererKunde, andererHw]) await expect(pick(r.id, mo("09:00"), 60, u)).rejects.toThrow("Nicht erlaubt");
    for (const m of [0, -60, 30, 90, 1440, NaN]) await expect(pick(r.id, mo("09:00"), m)).rejects.toThrow();
    await expect(pick(r.id, mo("09:00"), 60, hw, mo("09:00"))).rejects.toThrow("Vergangenheit");
    await expect(pick(r.id, new Date(NaN))).rejects.toThrow("Ungültiges Datum");
    expect(await termine()).toHaveLength(0);
  });

  it("nicht in abgelehnten Fenstern, nicht nach Storno und nicht doppelt", async () => {
    const abgelehnt = await anfrage();
    await rejectOptions(ctx, hw, abgelehnt.id);
    await expect(pick(abgelehnt.id, mo("09:00"))).rejects.toThrow("keiner offenen Wunschzeit");
    const storniert = await anfrage();
    await cancelRequest(ctx, kunde, storniert.id, now);
    await expect(pick(storniert.id, mo("09:00"))).rejects.toThrow("storniert");
    const r = await anfrage();
    await pick(r.id, mo("08:00"), 60);
    await expect(pick(r.id, mo("10:00"), 60)).rejects.toThrow("bereits bestätigt");
    expect(await termine()).toHaveLength(1);
  });

  it("ein fester Terminvorschlag des Kunden ist keine Wunschzeit, sondern wird als Ganzes angenommen", async () => {
    const r = await anfrage();
    const [o] = await propose(kunde, r.id, termin("14:00", "18:00"));
    await expect(pick(r.id, mo("15:00"), 60)).rejects.toThrow("keiner offenen Wunschzeit");
    await chooseOption(ctx, hw, r.id, o.id, now);
    expect((await getRequest(ctx, hw, r.id)).chosenOptionId).toBe(o.id);
  });

  it("eine Wunschzeit lässt sich nicht als Ganzes annehmen – sonst würde ein Notfall zum 24-Stunden-Termin", async () => {
    const r = await createRequest(ctx, kunde, { craftsmanId: hw.id, description: "Rohrbruch", notfall: true }, [], now);
    const [wish] = (await getRequest(ctx, hw, r.id)).options;
    expect(wish).toMatchObject({ kind: "zeitfenster", start: now, end: new Date(now.getTime() + DAY) });
    await expect(chooseOption(ctx, hw, r.id, wish.id, now)).rejects.toThrow("Uhrzeit");
    await pick(r.id, t("2030-01-04T11:00"), 60); // Notfall: auch heute
    expect((await getRequest(ctx, hw, r.id)).chosenOptionId).toBeTruthy();
  });

  it("der Kalender wird beim Zusagen voll geprüft, auch beim Notfall", async () => {
    const r = await anfrage();
    await blocker(mo("09:00"), mo("10:00"));
    await expect(pick(r.id, mo("08:00"), 120)).rejects.toThrow("blockiert");
    await blocker(now, new Date(now.getTime() + DAY));
    const notfall = await createRequest(ctx, kunde, { craftsmanId: hw.id, description: "Rohrbruch", notfall: true }, [], now);
    await expect(pick(notfall.id, t("2030-01-04T12:00"), 60)).rejects.toThrow("blockiert");
    expect(await termine()).toHaveLength(0);
  });

  it("Erstkundenrabatt gilt auch hier genau einmal", async () => {
    const [r1, r2] = [await anfrage(), await anfrage()];
    await Promise.all([pick(r1.id, mo("08:00"), 60), pick(r2.id, mo("10:00"), 60)]);
    const rows = await ctx.db.select().from(requests);
    expect(rows.flatMap((r) => r.conditions.map((c) => c.kind))).toEqual(["erstkunde"]);
  });
});

describe("Gleichzeitig: eine Aktion gewinnt, es bleibt kein verwaister Termin", () => {
  const fulfilled = (rs: PromiseSettledResult<unknown>[]) => rs.filter((r) => r.status === "fulfilled").length;
  /** Jeder konkrete Termin gehört zu genau einer bestätigten Anfrage. */
  async function konsistent() {
    const chosen = (await ctx.db.select().from(requests)).flatMap((r) => r.chosenOptionId ?? []);
    expect((await termine()).map((o) => o.id).sort()).toEqual(chosen.sort());
  }

  it("Doppelklick auf zwei Uhrzeiten", async () => {
    const r = await anfrage();
    expect(fulfilled(await Promise.allSettled([pick(r.id, mo("08:00"), 60), pick(r.id, mo("10:00"), 60)]))).toBe(1);
    await konsistent();
  });

  it("zwei Anfragen, überschneidende Uhrzeiten", async () => {
    const [r1, r2] = [await anfrage(), await anfrage([VORMITTAG], andererKunde)];
    const results = await Promise.allSettled([pick(r1.id, mo("08:00"), 120), pick(r2.id, mo("09:00"), 120)]);
    expect(fulfilled(results)).toBe(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { message: "Der Zeitraum überschneidet sich mit einem anderen Termin" } });
    await konsistent();
  });

  it("Zusage gegen Storno", async () => {
    const r = await anfrage();
    expect(fulfilled(await Promise.allSettled([pick(r.id, mo("08:00")), cancelRequest(ctx, kunde, r.id, now)]))).toBe(1);
    await konsistent();
  });

  it("Zusage gegen Ablehnung: nie bestätigt auf einem abgelehnten Fenster", async () => {
    const r = await anfrage();
    expect(fulfilled(await Promise.allSettled([pick(r.id, mo("08:00")), rejectOptions(ctx, hw, r.id)]))).toBe(1);
    await konsistent();
  });

  it("gleichzeitige Vorschläge beider Seiten: danach ist genau eine Seite dran", async () => {
    const r = await anfrage();
    await Promise.allSettled([propose(hw, r.id, termin("08:00", "09:00")), propose(kunde, r.id, termin("10:00", "11:00"))]);
    const after = await getRequest(ctx, kunde, r.id);
    expect(new Set(after.options.filter((o) => !o.rejected).map((o) => o.proposedById)).size).toBe(1);
    expect([turnOf(after, kunde.id), turnOf(after, hw.id)].sort()).toEqual(["du", "gegenseite"]);
  });
});

describe("Feste Reihenfolge: die zweite Aktion kommt genau zwischen Prüfung und Speichern", () => {
  /** Führt `dazwischen` unmittelbar vor dem nächsten Batch aus, also nach allen Prüfungen. */
  function vorDemBatch(dazwischen: () => Promise<unknown>) {
    const batch = ctx.db.batch.bind(ctx.db);
    ctx.db.batch = (async (queries: Parameters<typeof batch>[0]) => {
      ctx.db.batch = batch;
      await dazwischen();
      return batch(queries);
    }) as unknown as typeof ctx.db.batch;
  }

  it("Vorschläge nach einer Bestätigung oder einem Storno: nichts wird gespeichert oder abgelehnt, keine Mail", async () => {
    for (const art of ["bestätigt", "storniert"]) {
      const r = await anfrage();
      const [o] = await propose(hw, r.id, art === "bestätigt" ? termin("08:00", "09:00") : termin("10:00", "11:00"));
      vorDemBatch(() => (art === "bestätigt" ? chooseOption(ctx, kunde, r.id, o.id, now) : cancelRequest(ctx, kunde, r.id, now)));
      const vorher = (await getRequest(ctx, kunde, r.id)).options;
      await expect(propose(kunde, r.id, { kind: "zeitfenster", ...NACHMITTAG })).rejects.toThrow("inzwischen geändert");
      expect((await getRequest(ctx, kunde, r.id)).options).toEqual(vorher);
      expect(mails.at(-1)!.subject).toMatch(art === "bestätigt" ? "Termin bestätigt" : "Anfrage storniert");
    }
  });

  it("Storno nach einer Zusage: Der eben zugesagte Termin wird nicht ungeprüft storniert", async () => {
    const r = await anfrage();
    const optionen = ctx.db.query.options;
    const findMany = optionen.findMany.bind(optionen);
    optionen.findMany = ((args: Parameters<typeof findMany>[0]) => {
      optionen.findMany = findMany;
      return findMany(args).then(async (rows) => {
        await pick(r.id, mo("09:00")); // cancelRequest hat den alten Stand schon gelesen
        return rows;
      });
    }) as unknown as typeof findMany;
    await expect(cancelRequest(ctx, kunde, r.id, now)).rejects.toThrow("inzwischen geändert");
    expect(await getRequest(ctx, kunde, r.id)).toMatchObject({ cancelledAt: null, chosenOptionId: expect.any(Number) });
  });
});

describe("Anfrage anlegen: alles oder nichts", () => {
  it("bei jedem Fehler bleibt nichts zurück", async () => {
    const create = (input: object, files: unknown[] = [], at = now) =>
      createRequest(ctx, kunde, { craftsmanId: hw.id, description: "x", zeiten: [VORMITTAG], ...input }, files, at);
    await expect(create({ zeiten: [] })).rejects.toThrow("mindestens eine Zeit");
    await expect(create({ zeiten: Array(31).fill(VORMITTAG) })).rejects.toThrow("Höchstens 30");
    await expect(create({ zeiten: [{ start: mo("12:00"), end: mo("08:00") }] })).rejects.toThrow("Ende");
    await expect(create({ zeiten: [{ start: mo("08:00"), end: t("2030-03-07T08:00") }] })).rejects.toThrow("31 Tage");
    await expect(create({}, [], mo("09:00"))).rejects.toThrow("Vergangenheit");
    await expect(create({ craftsmanId: andererHw.id, notfall: true })).rejects.toThrow("keine Notfälle");
    await blocker(mo("08:00"), mo("12:00"));
    await expect(create({})).rejects.toThrow("Dieser Zeitraum ist nicht frei");
    expect(await ctx.db.$count(requests)).toBe(0);
    expect(await ctx.db.$count(options)).toBe(0);
    expect(mails).toHaveLength(0);
  });

  it("heute geht nur als Notfall, auch mit bestätigter Nummer; morgen geht", async () => {
    const create = (zeiten: object[], craftsmanId = andererHw.id) =>
      createRequest(ctx, kunde, { craftsmanId, description: "x", zeiten }, [], now);
    const heute = { start: t("2030-01-04T14:00"), end: t("2030-01-04T16:00") };
    const bisMorgen = { start: t("2030-01-04T23:00"), end: t("2030-01-05T09:00") };
    for (const zeiten of [[heute], [bisMorgen], [VORMITTAG, heute]])
      for (const id of [andererHw.id, hw.id]) await expect(create(zeiten, id)).rejects.toThrow("nur als Notfall");
    expect(await ctx.db.$count(requests)).toBe(0);
    expect((await create([{ start: t("2030-01-05T00:00"), end: t("2030-01-05T02:00") }])).urgency).toBe("kurzfristig");
    const notfall = await createRequest(ctx, kunde, { craftsmanId: hw.id, description: "x", notfall: true }, [], now);
    expect(notfall.urgency).toBe("notfall");
  });

  it("scheitert das Speichern eines Fotos, gibt es auch keine Anfrage und keine Mail", async () => {
    await ctx.db.run("create trigger kaputt before insert on images begin select raise(abort, 'voll'); end");
    const foto = new File([png(8)], "a.png", { type: "image/png" });
    await expect(createRequest(ctx, kunde, { craftsmanId: hw.id, description: "x", zeiten: [VORMITTAG] }, [foto], now)).rejects.toThrow();
    for (const table of [requests, options, images]) expect(await ctx.db.$count(table)).toBe(0);
    expect(mails).toHaveLength(0);
  });

  it("Zeiten und Fotos landen bei der richtigen Anfrage, auch gleichzeitig", async () => {
    const foto = (n: number) => new File([png(n)], "a.png", { type: "image/png" });
    const create = (k: User, zeit: typeof VORMITTAG, n: number) =>
      createRequest(ctx, k, { craftsmanId: hw.id, description: "x", zeiten: [zeit] }, [foto(n)], now);
    const [r1, r2] = await Promise.all([create(kunde, VORMITTAG, 15), create(andererKunde, NACHMITTAG, 17)]);
    for (const [r, k, zeit, n] of [[r1, kunde, VORMITTAG, 15], [r2, andererKunde, NACHMITTAG, 17]] as const) {
      const card = await getRequest(ctx, k, r.id);
      expect(card.options).toMatchObject([{ ...zeit, proposedById: k.id }]);
      expect((await loadImage(ctx, k, card.images[0].id)).data.length).toBe(n);
    }
  });

  it("in einer Wunschzeit genügt eine freie Stunde, ein fester Termin muss ganz frei sein", async () => {
    await blocker(mo("08:00"), mo("11:00"));
    const r = await anfrage();
    await expect(propose(kunde, r.id, termin("10:00", "12:00"))).rejects.toThrow("Dieser Zeitraum ist nicht frei");
    await expect(propose(hw, r.id, { kind: "zeitfenster", ...VORMITTAG })).rejects.toThrow("blockiert"); // der Handwerker belegt es ganz
    await expect(propose(kunde, r.id, { kind: "zeitfenster", ...VORMITTAG })).resolves.toHaveLength(1);
  });
});

it("Zeiten in ferner Zukunft: klare Meldung statt eines unerwarteten Fehlers", async () => {
  const r = await anfrage();
  const tag = (d: string) => ({ start: t(`${d}T08:00`), end: t(`${d}T09:00`) });
  for (const zeit of [tag("2041-01-01"), tag("9999-12-31"), { start: new Date(8.64e15 - 7_200_000), end: new Date(8.64e15) }]) {
    await expect(propose(kunde, r.id, { kind: "zeitfenster", ...zeit })).rejects.toThrow("höchstens 10 Jahre");
    await expect(propose(hw, r.id, { kind: "termin", ...zeit })).rejects.toThrow("höchstens 10 Jahre");
    await expect(anfrage([zeit])).rejects.toThrow("höchstens 10 Jahre");
  }
  await expect(propose(kunde, r.id, { kind: "zeitfenster", ...tag("2039-12-01") })).resolves.toHaveLength(1);
});

describe("Vorschläge: mehrere auf einmal, immer genau eine Seite ist dran", () => {
  it("eine Mail für alle; eigene Vorschläge ersetzen die offenen der Gegenseite", async () => {
    const r = await anfrage();
    mails.length = 0;
    await propose(hw, r.id, termin("15:00", "16:00"), termin("13:00", "14:00"));
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({ to: "k1@x.de", subject: "Neue Terminvorschläge von H1" });
    expect(mails[0].text).toContain("• Mo., 07.01., 13:00 – 14:00\n• Mo., 07.01., 15:00 – 16:00");
    let after = await getRequest(ctx, kunde, r.id);
    expect(after.options.filter((o) => !o.rejected).map((o) => o.proposedById)).toEqual([hw.id, hw.id]);
    expect([turnOf(after, kunde.id), turnOf(after, hw.id)]).toEqual(["du", "gegenseite"]);

    await propose(kunde, r.id, { kind: "zeitfenster", ...VORMITTAG });
    after = await getRequest(ctx, kunde, r.id);
    expect([turnOf(after, kunde.id), turnOf(after, hw.id)]).toEqual(["gegenseite", "du"]);
    await pick(r.id, mo("08:00")); // aus dem Gegenvorschlag wird mit einem Tipp ein Termin
  });

  it("ist eine Zeit ungültig, wird keine gespeichert und nichts abgelehnt", async () => {
    const r = await anfrage();
    await blocker(mo("15:00"), mo("16:00"));
    await expect(propose(hw, r.id, termin("13:00", "14:00"), termin("15:00", "16:00"))).rejects.toThrow("blockiert");
    await expect(propose(hw, r.id)).rejects.toThrow("mindestens eine Zeit");
    await expect(propose(hw, r.id, ...Array(7).fill(termin("13:00", "14:00")))).rejects.toThrow("Höchstens 6");
    expect((await getRequest(ctx, kunde, r.id)).options).toMatchObject([{ proposedById: kunde.id, rejected: false }]);
  });

  it("vergangene Vorschläge kann man nicht mehr annehmen", async () => {
    const r = await anfrage();
    const [o] = await propose(hw, r.id, termin("08:00", "09:00"));
    await expect(chooseOption(ctx, kunde, r.id, o.id, mo("08:00"))).rejects.toThrow("Vergangenheit");
  });
});

describe("Liste: wer dran ist, steht oben", () => {
  it("SQL (Sortierung, Zähler) und turnOf stimmen in allen Zuständen überein", async () => {
    // jede Kombination: keine/offene/abgelehnte Vorschläge beider Seiten × offen/bestätigt/storniert/beides
    const sides = [[], [false], [true], [true, false]];
    await pruefeReihenfolge(sides.flatMap((byKunde) => sides.flatMap((byHw) =>
      [{}, { chosenOptionId: 999 }, { cancelledAt: now }, { chosenOptionId: 999, cancelledAt: now }].map((extra) => ({
        extra,
        zeilen: [
          ...byKunde.map((rejected) => ({ von: kunde, rejected, kind: "termin" as const, ...VORMITTAG })),
          ...byHw.map((rejected) => ({ von: hw, rejected, kind: "termin" as const, ...VORMITTAG })),
        ],
      })))));
  });

  it("… auch zu jedem Zeitpunkt: vor, genau bei und nach Beginn oder Ende der Vorschläge", async () => {
    // jede Kombination: höchstens ein Vorschlag je Seite, als Termin oder Zeitfenster, offen oder abgelehnt
    const arten = [null, ...(["termin", "zeitfenster"] as const).flatMap((kind) => [false, true].map((rejected) => ({ kind, rejected })))];
    const faelle = arten.flatMap((a) => arten.map((b) => ({
      extra: {},
      zeilen: [...(a ? [{ von: kunde, ...a, ...VORMITTAG }] : []), ...(b ? [{ von: hw, ...b, ...NACHMITTAG }] : [])],
    })));
    const zeiten = [VORMITTAG.start, VORMITTAG.end, NACHMITTAG.end].flatMap((d) => [-1500, -500, 0, 500].map((ms) => new Date(d.getTime() + ms)));
    const gezaehlt = await pruefeReihenfolge(faelle, zeiten);
    expect(new Set(gezaehlt).size).toBeGreaterThan(1); // die Zeit macht wirklich einen Unterschied
  });

  type Fall = { extra: object; zeilen: { von: User; rejected: boolean; kind: "termin" | "zeitfenster"; start: Date; end: Date }[] };
  async function pruefeReihenfolge(faelle: Fall[], zeiten = [now]) {
    const ids: number[] = [];
    for (const { extra, zeilen } of faelle) {
      const [r] = await ctx.db
        .insert(requests)
        .values({ customerId: kunde.id, craftsmanId: hw.id, description: "x", urgency: "normal", conditions: [], ...extra })
        .returning();
      ids.push(r.id);
      if (zeilen.length) await ctx.db.insert(options).values(zeilen.map(({ von, ...o }) => ({ ...o, requestId: r.id, proposedById: von.id })));
    }
    const gezaehlt: number[] = [];
    for (const at of zeiten)
      for (const user of [kunde, hw]) {
        const all = (await Promise.all([1, 2, 3, 4].map((p) => listRequests(ctx, user, p, at)))).flat();
        expect(all.map((r) => r.id).sort((a, b) => a - b)).toEqual(ids);
        const rank = all.map((r) => (turnOf(r, user.id, at) === "du" ? 0 : !r.chosenOptionId && !r.cancelledAt ? 1 : 2));
        expect(rank).toEqual([...rank].sort()); // erst „du bist dran“, dann offene, dann der Rest – über Seiten hinweg
        for (const k of [0, 1, 2]) {
          const group = all.filter((_, i) => rank[i] === k).map((r) => r.id);
          if (zeiten.length === 1) expect(group.length).toBeGreaterThan(0);
          expect(group).toEqual([...group].sort((a, b) => b - a)); // jeweils neueste zuerst
        }
        const n = await countMyTurn(ctx, user, at);
        expect(n).toBe(rank.filter((x) => x === 0).length);
        if (user === kunde) gezaehlt.push(n);
      }
    for (const user of [andererKunde, andererHw]) expect(await countMyTurn(ctx, user)).toBe(0);
    return gezaehlt;
  }
});

/** Zählt die teuren Schritte: wie oft dayKey einen Tag berechnet. Anders als eine Zeitmessung unabhängig von Rechner und Last. */
async function zaehleTagesberechnungen(fn: () => Promise<unknown>) {
  const proto = Intl.DateTimeFormat.prototype;
  const original = Object.getOwnPropertyDescriptor(proto, "format")!;
  let n = 0;
  Object.defineProperty(proto, "format", { ...original, get() { n++; return original.get!.call(this); } });
  try {
    await fn();
  } finally {
    Object.defineProperty(proto, "format", original);
  }
  return n;
}

describe("Zeiten zum Antippen auf der Karte", () => {
  const times = async (user: User) => cardTimes(ctx, user, await listRequests(ctx, user), now);

  it("Handwerker: alle angebotenen Uhrzeiten lassen sich wirklich zusagen, belegte fehlen", async () => {
    await blocker(mo("09:00"), mo("10:00"));
    const r = await anfrage();
    const card = (await times(hw)).get(r.id)!;
    if (card.role !== "handwerker") throw new Error("falsche Rolle");
    const starts = (minutes: number) => card.choices.find((c) => c.minutes === minutes)!.wishes[0].starts;
    expect(starts(60)).toEqual([mo("08:00"), mo("10:00"), mo("11:00")]);
    expect(starts(120)).toEqual([mo("10:00")]);
    expect(starts(240)).toEqual([]);
    expect(card.choices[0].others).toHaveLength(6);
    expect(card.choices[0].others.slice(0, 2)).toEqual([mo("08:00"), mo("12:00")]);
    await pick(r.id, starts(120)[0], 120);
    expect((await times(hw)).size).toBe(0); // bestätigt: nichts mehr anzutippen
  });

  it("auch für Wunschzeiten nach Tag 21 wird der Kalender berücksichtigt", async () => {
    const window = { start: t("2030-06-03T08:00"), end: t("2030-06-03T12:00") };
    const r = await anfrage([window]);
    await blocker(window.start, t("2030-06-03T11:00"));
    const card = (await times(hw)).get(r.id)!;
    expect(card.role === "handwerker" && card.choices[0].wishes[0].starts).toEqual([t("2030-06-03T11:00")]);
  });

  it("bleibt schnell, auch wenn ein Kunde viele lange Fenster schickt und alle Tage voll sind", async () => {
    await ctx.db.update(users).set({ maxPerDay: 1 }).where(eq(users.id, hw.id));
    const tag = (n: number, h: number) => new Date(mo("00:00").getTime() + (n * 24 + h) * 3_600_000);
    for (let i = 0; i < 10; i++) {
      const [r] = await ctx.db.insert(requests)
        .values({ customerId: kunde.id, craftsmanId: hw.id, description: "x", urgency: "spaet", conditions: [] }).returning();
      await ctx.db.insert(options).values(Array.from({ length: 30 }, () => (
        { requestId: r.id, proposedById: kunde.id, kind: "zeitfenster" as const, start: tag(0, 0), end: tag(30, 0) })));
    }
    for (let n = 0; n < 31; n++) await addEntry(ctx, hw, { kind: "extern", start: tag(n, 7), end: tag(n, 8) });
    const list = await listRequests(ctx, hw);
    let cards: Awaited<ReturnType<typeof cardTimes>> = new Map();
    const schritte = await zaehleTagesberechnungen(async () => void (cards = await cardTimes(ctx, hw, list, now)));
    expect(schritte).toBeGreaterThan(0);
    expect(schritte).toBeLessThan(5_000); // ohne einen der beiden Zwischenspeicher mindestens 60.000; ohne beide blockierte das den Server rund 17 s lang
    const card = cards.get(list[0].id)!;
    expect(card.role === "handwerker" && card.choices.flatMap((x) => x.wishes.flatMap((w) => w.starts))).toEqual([]);
  }, 60_000);

  it("bleibt auch mit einem Jahr voller Tage und versetzten, weit verteilten Fenstern schnell", async () => {
    await ctx.db.update(users).set({ maxPerDay: 1 }).where(eq(users.id, hw.id));
    const tag = (n: number, h: number, sekunden = 0) => new Date(mo("00:00").getTime() + (n * 24 + h) * 3_600_000 + sekunden * 1000);
    for (let i = 0; i < 20; i++) {
      const [r] = await ctx.db.insert(requests)
        .values({ customerId: kunde.id, craftsmanId: hw.id, description: "x", urgency: "spaet", conditions: [] }).returning();
      await ctx.db.insert(options).values(Array.from({ length: 30 }, (_, j) => (
        { requestId: r.id, proposedById: kunde.id, kind: "zeitfenster" as const, start: tag(j * 11, 0, i * 30 + j + 1), end: tag(j * 11 + 30, 0) })));
    }
    for (let n = 0; n < 365; n++) await addEntry(ctx, hw, { kind: "extern", start: tag(n, 7), end: tag(n, 8) });
    const list = await listRequests(ctx, hw);
    expect(list).toHaveLength(20);
    const schritte = await zaehleTagesberechnungen(() => cardTimes(ctx, hw, list, now));
    expect(schritte).toBeGreaterThan(0);
    expect(schritte).toBeLessThan(50_000); // ohne einen der beiden Zwischenspeicher über eine Million; ohne countsPerDay dauerte es rund 9 s
  }, 60_000);

  it("Notfall: die ersten 6 freien Uhrzeiten", async () => {
    const r = await createRequest(ctx, kunde, { craftsmanId: hw.id, description: "Rohrbruch", notfall: true }, [], now);
    const card = (await times(hw)).get(r.id)!;
    const starts = card.role === "handwerker" ? card.choices[0].wishes[0].starts : [];
    expect(starts).toHaveLength(6);
    expect(starts[0]).toEqual(t("2030-01-04T11:00"));
  });

  it("Kunden sehen nur frei oder belegt, keine Titel oder Zeiten", async () => {
    const r = await anfrage();
    await blocker(mo("08:00"), mo("12:00"));
    const card = (await times(kunde)).get(r.id)!;
    expect(card.role === "kunde" && card.halves.slice(0, 2).map((h) => h.free)).toEqual([false, true]);
    expect(JSON.stringify(card)).not.toContain("Geheim");
  });

  it("die Dauer ist mit der zuletzt vorgeschlagenen vorausgewählt, sonst 2 Stunden", async () => {
    expect(await lastDuration(ctx, hw.id)).toBe(120);
    const r = await anfrage();
    await pick(r.id, mo("08:00"), 240);
    expect(await lastDuration(ctx, hw.id)).toBe(240);
    expect(await lastDuration(ctx, andererHw.id)).toBe(120);
    await propose(hw, (await anfrage([NACHMITTAG])).id, termin("12:00", "12:30")); // keine wählbare Dauer
    expect(await lastDuration(ctx, hw.id)).toBe(120);
  });
});

describe("Antwort-Link aus der Mail", () => {
  const tokenIn = (text: string) => text.match(/\/antwort\/(\S+)/)?.[1];
  const token = (u: User, requestId: number) => tokenIn(answerUrl(ctx, u.id, requestId))!;

  it("Terminmails führen direkt zur Anfrage – mit den Rechten des Empfängers", async () => {
    const r = await anfrage();
    const [o] = await propose(hw, r.id, termin("08:00", "09:00"));
    await rejectOptions(ctx, kunde, r.id);
    const [o2] = await propose(hw, r.id, termin("10:00", "11:00"));
    await chooseOption(ctx, kunde, r.id, o2.id, now);
    expect(o.id).not.toBe(o2.id);
    expect(mails.map((m) => m.to)).toEqual(["h1@x.de", "k1@x.de", "h1@x.de", "k1@x.de", "h1@x.de"]);
    for (const m of mails) {
      const access = (await openAnswer(ctx, tokenIn(m.text)!))!;
      expect([access.user.email, access.requestId]).toEqual([m.to, r.id]);
    }
    await cancelRequest(ctx, kunde, r.id, now); // Storno und Bewertung brauchen eine Anmeldung
    expect(tokenIn(mails.at(-1)!.text)).toBeUndefined();
    expect(mails.at(-1)!.text).toContain("http://app");
  });

  it("abgelaufen, manipuliert, falscher Zweck oder unbeteiligt: kein Zugriff", async () => {
    const r = await anfrage();
    const good = token(kunde, r.id);
    expect(await openAnswer(ctx, good)).toMatchObject({ requestId: r.id });
    expect(await openAnswer(ctx, good, Date.now() + 7 * DAY - 60_000)).not.toBeNull();
    expect(await openAnswer(ctx, good, Date.now() + 7 * DAY + 60_000)).toBeNull();
    const [, exp, sig] = good.split(".");
    const evil = Buffer.from(JSON.stringify({ uid: hw.id, rid: r.id, p: "antwort" })).toString("base64url");
    for (const bad of ["", "quatsch", `${evil}.${exp}.${sig}`, sign("login", { uid: kunde.id, rid: r.id }, ctx.secret, DAY), sign("antwort", { uid: kunde.id, rid: r.id }, "anders", DAY)])
      expect(await openAnswer(ctx, bad)).toBeNull();
    expect(await openAnswer(ctx, token(andererKunde, r.id))).toBeNull();
    expect(await openAnswer(ctx, token(kunde, 999))).toBeNull();
  });

  it("gilt nach dem Abmelden weiter, aber nicht nach dem Löschen des Kontos", async () => {
    const r = await anfrage();
    const good = token(kunde, r.id);
    await ctx.db.update(users).set({ sessionVersion: 5 }).where(eq(users.id, kunde.id));
    expect(await openAnswer(ctx, good)).not.toBeNull();
    await deleteAccount(ctx, kunde, { confirm: "LÖSCHEN" });
    expect(await openAnswer(ctx, good)).toBeNull();
  });

  it("Option und Foto müssen zur Anfrage des Links gehören", async () => {
    const foto = new File([png(8)], "a.png", { type: "image/png" });
    const [r1, r2] = [await anfrage(), await anfrage()];
    const r3 = await createRequest(ctx, kunde, { craftsmanId: hw.id, description: "x", zeiten: [VORMITTAG] }, [foto], now);
    const [o2] = await propose(hw, r2.id, termin("08:00", "09:00"));
    await expect(chooseOption(ctx, kunde, r1.id, o2.id, now)).rejects.toThrow("Nicht erlaubt");
    expect((await getRequest(ctx, kunde, r2.id)).chosenOptionId).toBeNull();
    const img = (await getRequest(ctx, kunde, r3.id)).images[0].id;
    await expect(loadImage(ctx, kunde, img, r3.id)).resolves.toBeDefined();
    await expect(loadImage(ctx, kunde, img, r1.id)).rejects.toThrow("Nicht erlaubt");
    await expect(getRequest(ctx, andererKunde, r1.id)).rejects.toThrow("Nicht erlaubt");
  });
});

it("ein gelöschter Blocker gibt die Zeit sofort wieder frei", async () => {
  const b = await blocker(mo("08:00"), mo("12:00"));
  await expect(anfrage()).rejects.toThrow("Dieser Zeitraum ist nicht frei");
  await deleteEntry(ctx, hw, b.id);
  await expect(anfrage()).resolves.toBeDefined();
});
