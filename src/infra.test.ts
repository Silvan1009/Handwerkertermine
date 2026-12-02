import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ctx as appCtx, validateProdEnv } from "./context";
import { calendarEntries, options, users } from "./db/schema";
import { UserError, userMessage } from "./errors";
import { createLimiter, DAY, HOUR } from "./ratelimit";
import { createRequest } from "./requests";
import { testCtx, wunsch } from "./test-ctx";
import { dayKey, dayRange, formatLocal, isDay, LocalDate, parseLocal } from "./time";

describe("userMessage", () => {
  it("zeigt Fachfehler und Validierungen (deutsch), verschluckt interne Fehler", () => {
    expect(userMessage(new UserError("Nicht erlaubt"))).toBe("Nicht erlaubt");
    expect(userMessage(z.coerce.number().int().safeParse("abc").error)).toMatch(/Zahl/);
    const orig = console.error;
    console.error = () => {};
    expect(userMessage(new Error("Failed query: select … params: opfer@example.com"))).toBe(
      "Unerwarteter Fehler – bitte später erneut versuchen",
    );
    console.error = orig;
  });
});

describe("Zeitzone Europe/Berlin – unabhängig vom Server", () => {
  it("Winter- und Sommerzeit", () => {
    expect(parseLocal("2030-01-07T08:00").toISOString()).toBe("2030-01-07T07:00:00.000Z");
    expect(parseLocal("2030-07-01T08:00").toISOString()).toBe("2030-07-01T06:00:00.000Z");
  });
  it("Umstellungstage", () => {
    expect(parseLocal("2030-03-31T12:00").toISOString()).toBe("2030-03-31T10:00:00.000Z");
    expect(parseLocal("2030-10-27T12:00").toISOString()).toBe("2030-10-27T11:00:00.000Z");
  });
  it("Kalendertage in Berliner Zeit, auch an Umstellungstagen", () => {
    expect(dayKey(new Date("2030-07-01T22:30:00Z"))).toBe("2030-07-02"); // 00:30 in Berlin
    const len = (k: string) => (dayRange(k)[1].getTime() - dayRange(k)[0].getTime()) / 3600_000;
    expect([len("2030-07-01"), len("2030-03-31"), len("2030-10-27")]).toEqual([24, 23, 25]);
    expect(dayRange("2030-12-31")[1].toISOString()).toBe("2030-12-31T23:00:00.000Z");
  });
  it("Unsinn → ungültiges Datum; Anzeige in Berliner Zeit", () => {
    expect(Number.isNaN(parseLocal("gestern").getTime())).toBe(true);
    expect(formatLocal(new Date("2030-07-01T06:00:00Z"))).toBe("Mo., 01.07., 08:00");
  });
  it("Tage und Uhrzeiten, die es nicht gibt, werden abgelehnt statt still verschoben", () => {
    for (const s of ["2030-02-31T08:00", "2030-13-01T08:00", "2030-01-07T24:00", "2030-01-07T08:60", "2030-03-31T02:30", "2030-01-07", "0050-01-01T08:00"]) {
      expect([s, parseLocal(s).getTime()]).toEqual([s, NaN]);
      expect(LocalDate.safeParse(s).success).toBe(false);
    }
    expect(parseLocal("2030-03-31T03:00").toISOString()).toBe("2030-03-31T01:00:00.000Z"); // gleich nach der Umstellung
    expect(parseLocal("2028-02-29T08:00:30").toISOString()).toBe("2028-02-29T07:00:30.000Z");
    expect(Number.isNaN(parseLocal("2030-10-27T02:30").getTime())).toBe(false); // gibt es sogar zweimal
    expect(["2028-02-29", "2030-02-29", "2030-13-01", "2030-1-7", "heute", "", "2030-01-07T00:00"].map(isDay))
      .toEqual([true, false, false, false, false, false, false]);
  });
});

describe("Ratelimit", () => {
  it("max. n pro Fenster, danach wieder frei", () => {
    let t = 0;
    const limit = createLimiter(() => t);
    limit("k", 2, 1000);
    limit("k", 2, 1000);
    expect(() => limit("k", 2, 1000)).toThrow("Zu viele");
    limit("anderer", 2, 1000);
    t = 1001;
    expect(() => limit("k", 2, 1000)).not.toThrow();
  });

  it("viele Schlüssel mit kurzem Fenster löschen ein 24-Stunden-Limit nicht vorzeitig", () => {
    let t = 0;
    const limit = createLimiter(() => t, 100);
    limit("tag", 1, DAY);
    for (let i = 0; i < 99; i++) limit(`a${i}`, 1, HOUR);
    t = 2 * HOUR; // die Stundenlimits sind abgelaufen und machen Platz
    for (let i = 0; i < 99; i++) limit(`b${i}`, 1, HOUR);
    expect(() => limit("tag", 1, DAY)).toThrow("Zu viele");
    t = DAY + 1;
    expect(() => limit("tag", 1, DAY)).not.toThrow();
  });

  it("der Speicher ist begrenzt: Der am längsten ungenutzte Schlüssel weicht, abgewiesene Versuche zählen als Nutzung", () => {
    const limit = createLimiter(() => 0, 3);
    for (const k of ["a", "b", "c"]) limit(k, 1, DAY);
    expect(() => limit("a", 1, DAY)).toThrow("Zu viele"); // jetzt ist b am längsten ungenutzt
    limit("d", 1, DAY);
    for (const k of ["a", "c", "d"]) expect(() => limit(k, 1, DAY)).toThrow("Zu viele");
    expect(() => limit("b", 1, DAY)).not.toThrow();
  });

  it("abgewiesene Versuche verlängern die Wartezeit nicht", () => {
    let t = 0;
    const limit = createLimiter(() => t);
    limit("k", 1, HOUR);
    t = HOUR - 1;
    expect(() => limit("k", 1, HOUR)).toThrow("Zu viele");
    t = HOUR;
    expect(() => limit("k", 1, HOUR)).not.toThrow();
  });
});

describe("Pflichtangaben in Produktion", () => {
  afterEach(() => vi.unstubAllEnvs());
  const env = (e: Record<string, string>) => Object.entries(e).forEach(([k, v]) => vi.stubEnv(k, v));
  const ok = { NODE_ENV: "production", AUTH_SECRET: "a".repeat(32), PHONE_SECRET: "b".repeat(32), SMTP_URL: "smtps://smtp.example.com" };

  it.each([
    ["AUTH_SECRET", ""], ["AUTH_SECRET", "a".repeat(31)], ["PHONE_SECRET", ""], ["PHONE_SECRET", `  ${"b".repeat(31)}  `], ["SMTP_URL", "  "],
  ])("%s = „%s“ verhindert den Start", (name, value) => {
    env({ ...ok, [name]: value });
    expect(() => validateProdEnv()).toThrow(name);
  });

  it("vollständig: startet, Leerzeichen am Rand zählen nicht mit", () => {
    env({ ...ok, AUTH_SECRET: ` ${ok.AUTH_SECRET} ` });
    expect(() => validateProdEnv()).not.toThrow();
    expect([appCtx.secret, appCtx.phoneSecret]).toEqual([ok.AUTH_SECRET, ok.PHONE_SECRET]);
  });

  it("in der Entwicklung ist nichts Pflicht, und die beiden Schlüssel sind verschieden", () => {
    env({ NODE_ENV: "development", AUTH_SECRET: "", PHONE_SECRET: "", SMTP_URL: "" });
    expect(() => validateProdEnv()).not.toThrow();
    expect(appCtx.secret).not.toBe(appCtx.phoneSecret);
  });
});

describe("Datenbank", () => {
  it("beim Serverstart wird eine Datei-Datenbank auf WAL gestellt", async () => {
    const dir = join(tmpdir(), "handwerkertermine-wal-test"); // fester Name: Es bleibt höchstens ein Ordner liegen
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // vom vorigen Lauf noch gesperrt
    }
    mkdirSync(dir, { recursive: true });
    vi.resetModules();
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("DATABASE_URL", `file:${join(dir, "x.db").replaceAll("\\", "/")}`);
    try {
      const { register } = await import("./instrumentation");
      const { ctx: frisch } = await import("./context");
      await register();
      expect(await frisch.db.get(sql`PRAGMA journal_mode`)).toMatchObject({ journal_mode: "wal" });
      (frisch.db as unknown as { $client: { close(): void } }).$client.close();
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // Windows gibt die Datei erst frei, wenn der Prozess endet
      }
    }
  });

  it("Fremdschlüssel sind an, bei gesperrter Datei wartet sie 5 Sekunden", async () => {
    const { ctx } = await testCtx();
    expect(await ctx.db.get(sql`PRAGMA foreign_keys`)).toMatchObject({ foreign_keys: 1 });
    expect(await ctx.db.get(sql`PRAGMA busy_timeout`)).toMatchObject({ timeout: 5000 });
    await expect(ctx.db.insert(calendarEntries).values({ craftsmanId: 999, kind: "blocker", start: new Date(0), end: new Date(1000) })).rejects.toThrow();
  });

  it("lehnt ungültige Werte auch dann ab, wenn die Fachlogik sie durchließe", async () => {
    const { ctx } = await testCtx();
    const user = (email: string, maxPerDay: number | null) => ctx.db.insert(users).values({ name: "H", email, role: "handwerker", maxPerDay }).returning();
    const [hw] = await user("1@x.de", null);
    await user("2@x.de", 1);
    await user("3@x.de", 50);
    await expect(user("4@x.de", 0)).rejects.toThrow();
    await expect(user("5@x.de", 51)).rejects.toThrow();
    const [kunde] = await ctx.db.insert(users).values({ name: "K", email: "k@x.de", role: "kunde" }).returning();
    const r = await createRequest(ctx, kunde, { craftsmanId: hw.id, description: "x", ...wunsch("normal") });
    const eintrag = (start: number, end: number) =>
      ctx.db.insert(calendarEntries).values({ craftsmanId: hw.id, kind: "blocker", start: new Date(start), end: new Date(end) }).returning();
    const vorschlag = (start: number, end: number) =>
      ctx.db.insert(options).values({ requestId: r.id, proposedById: hw.id, kind: "termin", start: new Date(start), end: new Date(end) }).returning();
    for (const insert of [eintrag, vorschlag]) {
      await expect(insert(5000, 5000)).rejects.toThrow();
      await expect(insert(5000, 4000)).rejects.toThrow();
      expect(await insert(4000, 5000)).toHaveLength(1);
    }
  });
});
