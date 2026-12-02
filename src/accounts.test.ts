import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { endAllSessions, openFlash, openRegistration, redeem, register, sealFlash, sendLink, sessionToken, sessionUser, sign, verify } from "./accounts";
import type { Ctx } from "./context";
import { users } from "./db/schema";
import { testCtx } from "./test-ctx";

describe("Tokens", () => {
  const t = sign("login", { uid: 42 }, "geheim", 1000, 0);
  it("gültiges Token liefert Daten", () => expect(verify(t, "login", "geheim", 999)).toMatchObject({ uid: 42 }));
  it("abgelaufen", () => expect(verify(t, "login", "geheim", 1001)).toBeNull());
  it("ungültige Ablaufzeit", () => expect(verify(sign("login", { uid: 42 }, "geheim", NaN, 0), "login", "geheim", 0)).toBeNull());
  it("falsches Secret", () => expect(verify(t, "login", "anders", 0)).toBeNull());
  it("falscher Zweck (Login-Link ≠ Session)", () => expect(verify(t, "session", "geheim", 0)).toBeNull());
  it("manipulierte Daten", () => {
    const [, exp, sig] = t.split(".");
    const evil = Buffer.from(JSON.stringify({ uid: 1, p: "login" })).toString("base64url");
    expect(verify(`${evil}.${exp}.${sig}`, "login", "geheim", 0)).toBeNull();
  });
  it("Müll", () => {
    for (const x of ["", "a.b", "a.b.c.d", "x.1.y"]) expect(verify(x, "login", "geheim")).toBeNull();
  });
});

describe("Registrierung, Login, Sitzung", () => {
  let ctx: Ctx, mails: Awaited<ReturnType<typeof testCtx>>["mails"];
  beforeEach(async () => ({ ctx, mails } = await testCtx()));
  const tokenFrom = (text: string) => text.match(/token=(\S+)/)![1];
  /** Link anfordern und Konto anlegen. */
  async function anlegen(email: string, data: object = { name: "Erika", role: "kunde" }) {
    await sendLink(ctx, email);
    return register(ctx, { ...data, token: tokenFrom(mails.at(-1)!.text) });
  }

  it("unbekannte Adresse: Link zum Anlegen, das Konto entsteht erst beim Absenden", async () => {
    await sendLink(ctx, " Erika@Example.com ");
    expect(mails[0]).toMatchObject({ to: "erika@example.com", subject: "Willkommen bei Handwerkertermine" });
    expect(mails[0].text).toContain("http://app/willkommen?token=");
    const token = tokenFrom(mails[0].text);
    expect(await openRegistration(ctx, token)).toEqual({ email: "erika@example.com", user: undefined });
    expect(await redeem(ctx, token)).toBeUndefined(); // Öffnen allein legt nichts an und meldet niemanden an
    expect(await ctx.db.query.users.findMany()).toHaveLength(0);
    expect(await register(ctx, { token, name: "Erika", role: "kunde", trade: "Maler", plz: "80331" }))
      .toMatchObject({ name: "Erika", email: "erika@example.com", role: "kunde", trade: null, plz: "80331" });
  });

  it("bekannte Adresse: Login-Link", async () => {
    const user = await anlegen("erika@example.com");
    await sendLink(ctx, "ERIKA@example.com");
    expect(mails[1].subject).toBe("Dein Login-Link");
    expect(await redeem(ctx, tokenFrom(mails[1].text))).toMatchObject({ id: user.id });
  });

  it("doppelt genutzter Link ändert das Konto nicht, sondern meldet nur an", async () => {
    const user = await anlegen("erika@example.com");
    const token = tokenFrom(mails[0].text);
    expect(await register(ctx, { token, name: "Fremder", role: "handwerker", trade: "Maler" })).toEqual(user);
    expect(await redeem(ctx, token)).toEqual(user);
    expect(await ctx.db.query.users.findMany()).toEqual([user]);
  });

  it("die E-Mail stammt nur aus dem Link; andere oder abgelaufene Tokens legen nichts an", async () => {
    const user = await anlegen("erika@example.com", { name: "Erika", role: "kunde", email: "chef@example.com" });
    expect(user.email).toBe("erika@example.com");
    const data = { name: "X", role: "kunde" };
    const tokens = ["quatsch", sign("login", { email: "x@x.de" }, ctx.secret, 1000), sign("register", { email: "x@x.de" }, "anders", 1000), sign("register", { email: "x@x.de" }, ctx.secret, -1)];
    for (const token of tokens) await expect(register(ctx, { ...data, token })).rejects.toThrow("ungültig oder abgelaufen");
    expect(await ctx.db.query.users.findMany()).toHaveLength(1);
  });

  it("Pflichtangaben: Name, Rolle, bei Handwerkern das Gewerk; PLZ nur fünfstellig", async () => {
    const reg = (data: object) => anlegen("h@x.de", data);
    await expect(reg({ name: "H", role: "handwerker" })).rejects.toThrow("Gewerk");
    await expect(reg({ name: " ", role: "kunde" })).rejects.toThrow("Name");
    await expect(reg({ name: "H", role: "admin" })).rejects.toThrow();
    await expect(reg({ name: "H", role: "kunde", plz: "80" })).rejects.toThrow("5 Ziffern");
    ctx.limit = () => {}; // hier geht es um die Angaben, nicht um das Limit für Links
    for (const bad of ["H\nBcc: x", "H\r", "H\r\n"]) {
      await expect(reg({ name: bad, role: "kunde" })).rejects.toThrow("Keine Zeilenumbrüche");
      await expect(reg({ name: "H", role: "handwerker", trade: bad })).rejects.toThrow("Keine Zeilenumbrüche");
    }
    expect(await ctx.db.query.users.findMany()).toHaveLength(0);
  });

  it("überlange Adressen werden abgelehnt, bevor sie im Ratelimit landen", async () => {
    const keys: string[] = [];
    ctx.limit = (key) => void keys.push(key);
    await expect(sendLink(ctx, `${"a".repeat(250)}@x.de`)).rejects.toThrow();
    expect(keys).toEqual([]);
  });

  it("höchstens 5 Links pro Adresse und Stunde – egal ob bekannt oder nicht", async () => {
    for (let i = 0; i < 5; i++) await sendLink(ctx, "a@x.de");
    await expect(sendLink(ctx, "A@x.de")).rejects.toThrow("Zu viele Versuche");
    expect(mails).toHaveLength(5);
  });

  it("Abmelden macht alle Sitzungen ungültig", async () => {
    const user = await anlegen("erika@example.com");
    const token = sessionToken(ctx, user);
    expect(await sessionUser(ctx, token)).toMatchObject({ id: user.id });
    await endAllSessions(ctx, user.id);
    expect(await sessionUser(ctx, token)).toBeUndefined();
    expect(await sessionUser(ctx, "quatsch")).toBeUndefined();
  });

  it("Abmelden macht auch alle vorher verschickten Links ungültig – Login- wie Registrierungslink", async () => {
    const user = await anlegen("erika@example.com");
    await sendLink(ctx, "erika@example.com");
    const [registrierung, login] = mails.map((m) => tokenFrom(m.text));
    for (const token of [registrierung, login]) expect(await redeem(ctx, token)).toMatchObject({ id: user.id });
    await endAllSessions(ctx, user.id);
    for (const token of [registrierung, login]) expect(await redeem(ctx, token)).toBeUndefined();
    expect(await openRegistration(ctx, registrierung)).toBeNull();
    await expect(register(ctx, { token: registrierung, name: "X", role: "kunde" })).rejects.toThrow("ungültig oder abgelaufen");
    await sendLink(ctx, "erika@example.com");
    expect(await redeem(ctx, tokenFrom(mails.at(-1)!.text))).toMatchObject({ id: user.id }); // ein neuer Link geht
    expect(await redeem(ctx, sign("login", { uid: user.id }, ctx.secret, 60_000))).toBeUndefined(); // ohne Version nie
  });

  it("gelöschtes Konto: auch eine Sitzung mit passender Version gilt nicht mehr", async () => {
    const user = await anlegen("erika@example.com");
    const token = sessionToken(ctx, user);
    await ctx.db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, user.id));
    expect(await sessionUser(ctx, token)).toBeUndefined();
  });

  it("Statusmeldungen: nur signierte werden angezeigt", () => {
    expect(openFlash(ctx, sealFlash(ctx, { kind: "error", text: "x" }))).toMatchObject({ kind: "error", text: "x" });
    expect(openFlash(ctx, "Ihr Konto ist gesperrt, rufen Sie 0900 an")).toBeNull();
  });
});
