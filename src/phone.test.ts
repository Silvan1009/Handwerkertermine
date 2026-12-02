import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { sign } from "./accounts";
import type { Ctx } from "./context";
import { requests, users, type Category } from "./db/schema";
import { Phone, confirmPhone, pendingPhone, phoneHash, requestPhoneCode } from "./phone";
import { createRequest, rateUrgency, type User } from "./requests";
import { testCtx, wunsch } from "./test-ctx";
import { standingOf, standingsOf } from "./urgency";

let ctx: Ctx, sms: Awaited<ReturnType<typeof testCtx>>["sms"];
let kunde: User, andererKunde: User, dritterKunde: User, handwerker: User;

beforeEach(async () => {
  ({ ctx, sms } = await testCtx());
  [kunde, andererKunde, dritterKunde, handwerker] = await ctx.db
    .insert(users)
    .values([
      { name: "K1", email: "k1@x.de", role: "kunde" },
      { name: "K2", email: "k2@x.de", role: "kunde" },
      { name: "K3", email: "k3@x.de", role: "kunde" },
      { name: "H1", email: "h1@x.de", role: "handwerker", notfall: true },
    ])
    .returning();
});

const lastCode = () => sms.at(-1)!.text.match(/\d{6}/)![0];
const load = async (u: User) => (await ctx.db.query.users.findFirst({ where: eq(users.id, u.id) }))!;
/** Kompletter Ablauf: Code anfordern, Code aus der SMS eingeben → frischer User aus der DB. */
async function verifyPhone(u: User, phone = "0151 2345678") {
  const token = await requestPhoneCode(ctx, u, phone);
  await confirmPhone(ctx, u, { token, code: lastCode() });
  return load(u);
}
const snapshot = async (id: number) => (await ctx.db.query.requests.findFirst({ where: eq(requests.id, id) }))!.customerPhoneHash;
/** Konto löschen (wie in src/deletion.ts: phoneHash bleibt) und mit derselben Adresse neu anfangen. */
async function neuesKonto(alt: User) {
  await ctx.db.update(users).set({ email: `geloescht-${alt.id}@invalid`, deletedAt: new Date() }).where(eq(users.id, alt.id));
  return (await ctx.db.insert(users).values({ name: "Neu", email: alt.email, role: "kunde" }).returning())[0];
}
const anfrage = (u: User, urgency: Category) => createRequest(ctx, u, { craftsmanId: handwerker.id, description: "Rohrbruch", ...wunsch(urgency) });

it("Normalisierung: Trennzeichen raus, „(0)“ nur nach der Landesvorwahl, 0 → +49, 00 → +, nur +<8–15 Ziffern>", () => {
  for (const s of [
    "0151 2345678", "0151-234 5678", "(0151) 2345678", "0151/2345678", "0151.234.5678", "+49 151 2345678", "0049 151 2345678",
    "+49 0151 2345678", "+49 (0) 151 2345678", "+49(0)151/2345678", "0049 (0) 151 2345678",
  ])
    expect([s, Phone.parse(s)]).toEqual([s, "+491512345678"]);
  expect(Phone.parse("+43 (0) 660 1234567")).toBe("+436601234567");
  for (const s of ["", "1234", "0151 abc", "+12", "+49 151 234567890123456", "(0)151 2345678", "+49 151 (0) 2345678"])
    expect(() => Phone.parse(s), s).toThrow("Ungültige Handynummer");
});

it("der Nummern-Hash hängt an einem eigenen Schlüssel: Ein neues AUTH_SECRET lässt die Bewertungen nicht verwaisen", () => {
  const hash = phoneHash(ctx, "+491512345678");
  expect(phoneHash({ ...ctx, secret: "neu" }, "+491512345678")).toBe(hash);
  expect(phoneHash({ ...ctx, phoneSecret: "neu" }, "+491512345678")).not.toBe(hash);
});

describe("Bestätigen per SMS-Code", () => {
  it("Code per SMS → richtiger Code → Hash + letzte 2 Ziffern gespeichert, Klartext nirgends", async () => {
    const token = await requestPhoneCode(ctx, kunde, "0151 23456-78");
    expect(sms).toEqual([{ to: "+491512345678", text: expect.stringMatching(/Bestätigungscode.*\d{6}/) }]);
    expect(pendingPhone(ctx, kunde, token)).toEqual({ hint: "78" });
    expect(pendingPhone(ctx, andererKunde, token)).toBeNull();
    expect(token).not.toContain(lastCode());
    await confirmPhone(ctx, kunde, { token, code: lastCode() });
    const u = await load(kunde);
    expect(u).toMatchObject({ phoneHash: phoneHash(ctx, "+491512345678"), phoneHint: "78" });
    // Klartextnummer weder in der DB noch im Token (Token ist base64-JSON, also lesbar)
    const dump = JSON.stringify(await ctx.db.select().from(users));
    for (const s of ["15123456", "4915123456"]) {
      expect(dump).not.toContain(s);
      expect(Buffer.from(token.split(".")[0], "base64url").toString()).not.toContain(s);
    }
  });

  it("falscher Code, abgelaufenes Token, fremde uid, manipuliertes Token → abgelehnt", async () => {
    const token = await requestPhoneCode(ctx, kunde, "01512345678");
    const code = lastCode();
    await expect(confirmPhone(ctx, kunde, { token, code: code === "000000" ? "111111" : "000000" })).rejects.toThrow("Falscher Code");
    await expect(confirmPhone(ctx, andererKunde, { token, code })).rejects.toThrow("Code abgelaufen");
    await expect(confirmPhone(ctx, kunde, { token: token.slice(0, -2) + "xx", code })).rejects.toThrow("Code abgelaufen");
    const old = sign("phone", { uid: kunde.id, hash: "h", hint: "78", code: "c" }, ctx.secret, 10 * 60_000, Date.now() - 11 * 60_000);
    await expect(confirmPhone(ctx, kunde, { token: old, code })).rejects.toThrow("Code abgelaufen");
    expect((await load(kunde)).phoneHash).toBeNull();
    expect((await load(andererKunde)).phoneHash).toBeNull();
  });

  it("nur für Kunden, deren Konto noch besteht", async () => {
    await expect(requestPhoneCode(ctx, handwerker, "01512345678")).rejects.toThrow("Nicht erlaubt");
    expect(sms).toEqual([]);
    const token = await requestPhoneCode(ctx, kunde, "01512345678");
    await expect(confirmPhone(ctx, { ...kunde, role: "handwerker" }, { token, code: lastCode() })).rejects.toThrow("Nicht erlaubt");
    // zwischen Laden der Seite und Absenden gelöscht: user.deletedAt ist hier noch null
    const r = await anfrage(kunde, "normal");
    await ctx.db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, kunde.id));
    await expect(confirmPhone(ctx, kunde, { token, code: lastCode() })).rejects.toThrow("Nicht erlaubt");
    expect((await load(kunde)).phoneHash).toBeNull();
    expect(await snapshot(r.id)).toBeNull();
    await expect(requestPhoneCode(ctx, await load(kunde), "01512345678")).rejects.toThrow("Nicht erlaubt");
  });

  it("Ratelimits: 3 Codes pro Nutzer/Stunde (und pro Nummer), 5 Prüfversuche pro Nutzer/Stunde", async () => {
    for (let i = 0; i < 3; i++) await requestPhoneCode(ctx, kunde, `0151100000${i}`);
    await expect(requestPhoneCode(ctx, kunde, "01511000009")).rejects.toThrow("Zu viele Versuche");
    expect(sms).toHaveLength(3);
    // dieselbe Nummer über mehrere Konten: höchstens 3 SMS
    for (let i = 0; i < 3; i++) await requestPhoneCode(ctx, i < 2 ? andererKunde : dritterKunde, "01519999999");
    await expect(requestPhoneCode(ctx, dritterKunde, "01519999999")).rejects.toThrow("Zu viele Versuche");

    const token = await requestPhoneCode(ctx, andererKunde, "01518888888");
    for (let i = 0; i < 5; i++) await expect(confirmPhone(ctx, andererKunde, { token, code: "x" })).rejects.toThrow("Falscher Code");
    await expect(confirmPhone(ctx, andererKunde, { token, code: lastCode() })).rejects.toThrow("Zu viele Versuche");
  });

  it("andere Nummer bestätigen ersetzt die alte", async () => {
    await verifyPhone(kunde, "01511111111");
    expect(await verifyPhone(kunde, "01512222222")).toMatchObject({ phoneHash: phoneHash(ctx, "+491512222222"), phoneHint: "22" });
  });
});

describe("Eine Nummer – ein aktives Konto", () => {
  it("Nummer eines anderen aktiven Kontos → abgelehnt (bei der Anfrage und bei der Bestätigung)", async () => {
    await verifyPhone(kunde);
    await expect(requestPhoneCode(ctx, andererKunde, "+49 151 2345678")).rejects.toThrow("bereits bei einem anderen Konto");
    expect(sms).toHaveLength(1); // keine SMS

    // Wettlauf: beide fordern einen Code an, bevor einer bestätigt
    const t1 = await requestPhoneCode(ctx, andererKunde, "01513333333");
    const c1 = lastCode();
    await verifyPhone(kunde, "01513333333");
    await expect(confirmPhone(ctx, andererKunde, { token: t1, code: c1 })).rejects.toThrow("bereits bei einem anderen Konto");
    expect((await load(andererKunde)).phoneHash).toBeNull();
  });

  it("bestätigen zwei gleichzeitig dieselbe Nummer, gewinnt genau einer – nur dessen Anfragen hängen danach an ihr", async () => {
    const wer = [kunde, andererKunde];
    const ids = [(await anfrage(kunde, "normal")).id, (await anfrage(andererKunde, "normal")).id];
    const codes: { token: string; code: string }[] = [];
    for (const u of wer) codes.push({ token: await requestPhoneCode(ctx, u, "01514444444"), code: lastCode() });
    const results = await Promise.allSettled(wer.map((u, i) => confirmPhone(ctx, u, codes[i])));
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { message: expect.stringContaining("bereits bei einem anderen Konto") } });
    const hash = phoneHash(ctx, "+491514444444");
    expect(await Promise.all(ids.map(snapshot))).toEqual(results.map((r) => (r.status === "fulfilled" ? hash : null)));
  });

  it("Sperre lässt sich auch nicht umgehen, indem man vor dem Löschen die Nummer wechselt", async () => {
    kunde = await verifyPhone(kunde, "0151 1111111");
    const r = await anfrage(kunde, "notfall");
    expect(await snapshot(r.id)).toBe(kunde.phoneHash);
    await rateUrgency(ctx, handwerker, r.id, "katastrophe");
    await verifyPhone(kunde, "0151 2222222");
    expect(await snapshot(r.id)).toBe(kunde.phoneHash); // bleibt bei der Nummer, unter der sie gestellt wurde
    expect((await standingOf(ctx, kunde.id)).locked).toBe(true);

    const neu = await neuesKonto(kunde);
    for (const nummer of ["0151 1111111", "0151 2222222"]) // weder mit der alten noch mit der neuen Nummer
      expect(await standingOf(ctx, (await verifyPhone(neu, nummer)).id)).toMatchObject({ ratings: ["katastrophe"], locked: true });
  });

  it("… auch nicht mit Anfragen von vor der ersten Bestätigung: Sie hängen ab dann an der Nummer", async () => {
    const r = await anfrage(kunde, "normal");
    const fremd = await anfrage(andererKunde, "normal");
    expect(await snapshot(r.id)).toBeNull();
    kunde = await verifyPhone(kunde, "0151 1111111");
    expect(await snapshot(r.id)).toBe(kunde.phoneHash);
    expect(await snapshot(fremd.id)).toBeNull();
    await rateUrgency(ctx, handwerker, r.id, "katastrophe");
    await verifyPhone(kunde, "0151 2222222");
    const neu = await verifyPhone(await neuesKonto(kunde), "0151 1111111");
    expect(await standingOf(ctx, neu.id)).toMatchObject({ ratings: ["katastrophe"], locked: true });
  });

  it("maßgeblich ist die Nummer in der Datenbank, nicht die in einer veralteten Sitzung", async () => {
    const verified = await verifyPhone(kunde);
    expect(await snapshot((await anfrage(kunde, "normal")).id)).toBe(verified.phoneHash); // kunde.phoneHash ist hier noch null
  });

  it("jede Bewertung zählt nur einmal, auch wenn Konto und Nummer beide passen", async () => {
    kunde = await verifyPhone(kunde);
    await rateUrgency(ctx, handwerker, (await anfrage(kunde, "normal")).id, "gut");
    expect((await standingsOf(ctx, [kunde.id, andererKunde.id])).get(kunde.id)).toMatchObject({ ratings: ["gut"], score: 4 });
  });

  it("Sperre lässt sich nicht per Neu-Konto umgehen: gelöschtes Konto gibt die Nummer frei, die Bewertungen gehen mit", async () => {
    // Kunde 1 bestätigt seine Nummer, übertreibt einen Notfall → gesperrt
    await verifyPhone(kunde);
    kunde = await load(kunde);
    await rateUrgency(ctx, handwerker, (await anfrage(kunde, "notfall")).id, "katastrophe");
    expect((await standingOf(ctx, kunde.id)).locked).toBe(true);
    await expect(anfrage(kunde, "notfall")).rejects.toThrow("gesperrt");

    // … löscht sein Konto (anonymisiert wie in src/deletion.ts; phoneHash bleibt) und registriert sich neu
    await ctx.db.update(users).set({ name: "Gelöschtes Konto", email: `geloescht-${kunde.id}@invalid`, deletedAt: new Date() }).where(eq(users.id, kunde.id));
    const [neu] = await ctx.db.insert(users).values({ name: "Neu", email: "k1@x.de", role: "kunde" }).returning();
    // ohne Nummer: kein Notfall; normale Anfrage geht
    await expect(anfrage(neu, "notfall")).rejects.toThrow("bestätigter Handynummer");
    await expect(anfrage(neu, "normal")).resolves.toBeDefined();
    expect((await standingOf(ctx, neu.id)).locked).toBe(false);

    // dieselbe Nummer ist erlaubt (gehört nur einem gelöschten Konto) – aber die Sperre kommt mit
    const verified = await verifyPhone(neu);
    expect(verified.phoneHash).toBe(kunde.phoneHash);
    expect(await standingOf(ctx, neu.id)).toMatchObject({ ratings: ["katastrophe"], locked: true });
    await expect(anfrage(verified, "notfall")).rejects.toThrow("gesperrt");
    await expect(anfrage(verified, "kurzfristig")).rejects.toThrow("gesperrt");

    // zusammengezählt in beide Richtungen, auch in der Mehrfachabfrage (Handwerkeransicht); andere Kunden unberührt
    for (let i = 0; i < 2; i++) await rateUrgency(ctx, handwerker, (await anfrage(verified, "normal")).id, "gut");
    const s = await standingsOf(ctx, [neu.id, andererKunde.id]);
    expect(s.get(neu.id)).toMatchObject({ ratings: ["gut", "gut", "katastrophe"], score: 0, locked: false });
    expect(s.get(andererKunde.id)).toMatchObject({ ratings: [], score: 3 });
    await expect(anfrage(verified, "notfall")).resolves.toBeDefined(); // Sperre regulär aufgehoben
  });
});

describe("Pflicht für Notfall und kurzfristig", () => {
  it("ohne bestätigte Nummer nur normal/spät – mit Hinweis aufs Profil", async () => {
    for (const u of ["notfall", "kurzfristig"] as const) await expect(anfrage(kunde, u)).rejects.toThrow(/bestätigter Handynummer.*\/profil/);
    for (const u of ["normal", "spaet"] as const) await expect(anfrage(kunde, u)).resolves.toBeDefined();
    const verified = await verifyPhone(kunde);
    for (const u of ["notfall", "kurzfristig"] as const) await expect(anfrage(verified, u)).resolves.toBeDefined();
  });

  it("Anfrage an ein gelöschtes Handwerkerkonto → „Handwerker unbekannt“", async () => {
    await ctx.db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, handwerker.id));
    await expect(anfrage(kunde, "normal")).rejects.toThrow("Handwerker unbekannt");
  });
});
