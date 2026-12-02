import { expect, test } from "@playwright/test";
import { andereZeiten, anfragen, eigeneZeit, loginAs, registerAndLogin, trackErrors } from "./helpers";

// Jeder Fehler im Browser (z. B. Hydration-Fehler durch ungültiges HTML) lässt den Test scheitern.
const browserErrors: string[] = [];
test.beforeEach(() => void (browserErrors.length = 0));
test.afterEach(() => expect(browserErrors).toEqual([]));

// Seed-Reihenfolge: 1 = Erika (Kundin), 2 = Müller Sanitär

/** Erzeugt im Browser ein PNG mit 2400×1800 px (wie ein Handyfoto, nur kleiner in Bytes). */
async function bigPng(page: import("@playwright/test").Page) {
  const b64 = await page.evaluate(async () => {
    const c = new OffscreenCanvas(2400, 1800);
    const g = c.getContext("2d")!;
    g.fillStyle = "#c33";
    g.fillRect(0, 0, 2400, 1800);
    const blob = await c.convertToBlob({ type: "image/png" });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return btoa(Array.from(bytes, (x) => String.fromCharCode(x)).join(""));
  });
  return Buffer.from(b64, "base64");
}

test("Anfrage mit Foto → Vorschlag → Annahme → Bewertung", async ({ browser }) => {
  const kunde = await loginAs(browser, 1, browserErrors);
  const hw = await loginAs(browser, 2, browserErrors);

  await anfragen(kunde, {
    trade: "Sanitär", name: "Müller Sanitär", text: "Rohrbruch im Keller", urgency: "notfall",
    // großes Foto (2400×1800) – wird im Browser auf max. 1600 px verkleinert
    foto: async () => {
      await kunde.locator("[name=images]").setInputFiles({ name: "rohr.png", mimeType: "image/png", buffer: await bigPng(kunde) });
      await kunde.waitForFunction(() => (document.querySelector("[name=images]") as HTMLInputElement).files?.[0]?.type === "image/jpeg");
    },
  });

  await hw.reload();
  // Handwerker sieht das Foto, verkleinert auf 1600 px Breite
  const foto = hw.locator('article img[alt="Foto zur Anfrage"]');
  await expect(foto).toHaveCount(1);
  await expect.poll(() => foto.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1600);
  await eigeneZeit(hw.locator("article"), "2030-07-01T08:00", "2030-07-01T10:00");
  await expect(hw.locator("article .termine li")).toContainText("Mo., 01.07., 08:00"); // Berliner Zeit hin und zurück

  await kunde.reload();
  await kunde.getByRole("button", { name: "Annehmen" }).click();
  await expect(kunde.locator("article")).toContainText("· bestätigt ·");

  await hw.reload();
  await hw.locator("article", { hasText: "Rohrbruch im Keller" }).getByRole("button", { name: /👍/ }).click();
  await expect(hw.locator("article")).toContainText("Einschätzung bewertet: 👍");
});

test("fremde Meldungen in der URL werden ignoriert, Abmelden entwertet alte Cookies und Links", async ({ browser }) => {
  const name = `Abmelden ${Date.now()}`;
  const page = await registerAndLogin(browser, { name, role: "kunde" }, browserErrors);
  await page.goto("/?flash=Ihr%20Konto%20ist%20gesperrt%2C%20rufen%20Sie%200900%20an");
  await expect(page.getByText("0900")).toHaveCount(0);

  // Login-Link anfordern: Öffnen allein meldet nicht an, erst der Knopf
  await page.goto("/postfach");
  const email = (await page.locator("article", { hasText: "abmelden" }).first().innerText()).match(/abmelden[\w.]+@example\.com/)![0];
  const other = await (await browser.newContext()).newPage();
  trackErrors(other, browserErrors);
  await other.goto("/");
  await other.locator("[name=email]").fill(email);
  await other.getByRole("button", { name: "Weiter" }).click();
  await expect(other.getByText("✉️")).toBeVisible();
  await other.goto("/postfach");
  const link = (await other.locator("article", { hasText: email }).filter({ hasText: "Dein Login-Link" }).first().getByRole("link").getAttribute("href"))!;
  await other.goto(link);
  await expect(other.locator("form", { hasText: "Anmeldung bestätigen" })).toContainText(email);
  await other.goto("/");
  await expect(other.getByRole("heading", { name: "Anmelden oder registrieren" })).toBeVisible();
  await other.goto(link);
  await other.getByRole("button", { name: "Jetzt anmelden" }).click();
  await expect(other.getByText(`Angemeldet als ${name}`)).toBeVisible();

  await page.goto("/");
  const stolen = await page.context().cookies();
  await page.getByRole("button", { name: "Abmelden" }).click();
  await expect(page.getByRole("heading", { name: "Anmelden oder registrieren" })).toBeVisible();
  const thief = await (await browser.newContext()).newPage();
  trackErrors(thief, browserErrors);
  await thief.context().addCookies(stolen);
  await thief.goto("/");
  await expect(thief.getByRole("heading", { name: "Anmelden oder registrieren" })).toBeVisible();
  await thief.goto(link); // der alte Login-Link ist mit dem Abmelden wertlos
  await expect(thief.getByText("❌ Login-Link ungültig oder abgelaufen")).toBeVisible();
});

test("Sicherheits-Header: Seiten dürfen nicht eingebettet werden, Fotos führen nichts aus", async ({ browser }) => {
  const hw = await loginAs(browser, 2, browserErrors);
  const seite = (await hw.request.get("/")).headers();
  expect(seite["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect([seite["x-frame-options"], seite["x-content-type-options"], seite["referrer-policy"]]).toEqual(["DENY", "nosniff", "same-origin"]);
  const foto = (await hw.request.get("/bild/1")).headers(); // Foto aus dem ersten Test
  expect([foto["content-security-policy"], foto["x-content-type-options"], foto["referrer-policy"], foto["cache-control"]])
    .toEqual(["default-src 'none'; sandbox", "nosniff", "no-referrer", "private, no-cache"]);
  expect((await hw.request.get("/bild/abc")).status()).toBe(404);
});

test("Fotos sehen nur Beteiligte", async ({ browser }) => {
  const beteiligt = await loginAs(browser, 2, browserErrors); // Müller – hat die Anfrage mit Foto aus dem ersten Test
  const ok = await beteiligt.request.get("/bild/1");
  expect(ok.status()).toBe(200);
  expect(ok.headers()["content-type"]).toBe("image/jpeg");
  const fremd = await loginAs(browser, 3, browserErrors); // Schmidt Elektro – nicht beteiligt
  const res = await fremd.request.get("/bild/1");
  expect(res.status()).toBe(404);
  const anonym = await (await browser.newContext()).request.get("http://localhost:3200/bild/1");
  expect(anonym.status()).toBe(401);
});

/** Berliner Ortszeit in `hours` Stunden als datetime-local-Wert (volle Stunde). */
const berlinIn = (hours: number) =>
  new Date(Date.now() + hours * 3600_000).toLocaleString("sv-SE", { timeZone: "Europe/Berlin" }).slice(0, 13).replace(" ", "T") + ":00";

test("Storno: unbestätigt jederzeit, bestätigt nur bis 24 h vorher", async ({ browser }) => {
  const kunde = await loginAs(browser, 1, browserErrors);
  const hw = await loginAs(browser, 3, browserErrors); // Schmidt Elektro

  const anfrage = (text: string) => anfragen(kunde, { trade: "Elektriker", name: "Schmidt Elektro", text, urgency: "spaet" });

  // 1) Unbestätigt → zurückziehen; der Handwerker sieht „storniert“ und kann nichts mehr vorschlagen
  const a1 = await anfrage("Steckdose locker");
  await a1.getByRole("button", { name: "Stornieren" }).click();
  await expect(a1).toContainText("· storniert ·");
  await hw.goto("/");
  const h1 = hw.locator("article", { hasText: "Steckdose locker" });
  await expect(h1).toContainText("· storniert ·");
  await expect(h1.getByRole("button", { name: "Vorschlagen" })).toHaveCount(0);

  // 2) Bestätigter Termin in ~3 h → kein Storno mehr, nur Hinweis (dafür ohne den Urlaub aus den Seed-Daten)
  await hw.goto("/kalender");
  await hw.locator("#eintraege li", { hasText: "Urlaub" }).getByRole("button", { name: "Löschen" }).click();
  await expect(hw.getByText("✅ Eintrag gelöscht")).toBeVisible();
  const a2 = await anfrage("Licht flackert");
  await hw.goto("/");
  const h2 = hw.locator("article", { hasText: "Licht flackert" });
  await eigeneZeit(h2, berlinIn(3), berlinIn(4));
  await expect(h2.locator(".termine li")).toHaveCount(1);
  await kunde.goto("/");
  await a2.getByRole("button", { name: "Annehmen" }).click();
  await expect(a2).toContainText("· bestätigt ·");
  await expect(a2.getByRole("button", { name: "Stornieren" })).toHaveCount(0);
  await expect(a2).toContainText("Stornierung nur bis 24 h vor dem Termin möglich");
});

test("Zusammenspiel: Blocker im Kalender verhindert Vorschläge – auch Gegenvorschläge des Kunden", async ({ browser }) => {
  const hw = await loginAs(browser, 3, browserErrors); // Schmidt Elektro
  const kunde = await loginAs(browser, 1, browserErrors);

  // Handwerker blockiert im Kalender den ganzen 6. Mai 2030
  await hw.goto("/kalender?tag=2030-05-06");
  await hw.getByRole("form", { name: "Blockieren" }).getByRole("button", { name: "Ganzer Tag" }).click();
  await expect(hw.getByText("✅ Blocker eingetragen")).toBeVisible();

  await anfragen(kunde, { trade: "Elektriker", name: "Schmidt Elektro", text: "Sicherung fliegt raus", urgency: "spaet" });

  // Vorschlag des Handwerkers am blockierten Tag → abgelehnt
  await hw.goto("/");
  const h = hw.locator("article", { hasText: "Sicherung fliegt raus" });
  await eigeneZeit(h, "2030-05-06T09:00", "2030-05-06T10:00");
  await expect(hw.getByText("❌ Der Handwerker hat diesen Zeitraum blockiert")).toBeVisible();

  // Gegenvorschlag des Kunden am blockierten Tag → ebenfalls abgelehnt, ohne private Details
  const k = kunde.locator("article", { hasText: "Sicherung fliegt raus" });
  await andereZeiten(k);
  await eigeneZeit(k, "2030-05-06T14:00", "2030-05-06T15:00");
  await expect(kunde.getByText("❌ Dieser Zeitraum ist nicht frei")).toBeVisible(); // ohne Grund
  await expect(kunde.getByText("blockiert")).toHaveCount(0);
});
