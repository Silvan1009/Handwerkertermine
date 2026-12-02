import { expect, type Browser, type Locator, type Page } from "@playwright/test";
import { sign } from "../src/accounts";

/** Sammelt Browser-Fehler einer Seite (Hydration, Konsole) – im Test am Ende `expect(errors).toEqual([])`. */
export function trackErrors(page: Page, errors: string[]) {
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
}

/**
 * Folgt einem Link und wartet, bis die neue Seite fertig geladen ist. Ohne das Warten meldet der Dev-Server bei sofortigem
 * Weiterklicken gelegentlich „Connection closed.“ (im Produktions-Build nicht).
 */
export async function folgen(link: Locator) {
  const geladen = link.page().waitForEvent("load");
  await link.click();
  await geladen;
}

/** Meldet einen Seed-Nutzer an: signierter Login-Link (wie aus der Mail) und der Knopf auf der Bestätigungsseite.
 *  Seed-Nutzer nie abmelden – das entwertet die Links für alle parallel laufenden Tests. */
export async function loginAs(browser: Browser, uid: number, errors: string[]) {
  const page = await (await browser.newContext()).newPage();
  trackErrors(page, errors);
  await page.goto(`/login?token=${sign("login", { uid, v: 0 }, "e2e-secret", 60_000)}`);
  await page.getByRole("button", { name: "Jetzt anmelden" }).click();
  await expect(page.getByText("Angemeldet als")).toBeVisible();
  return page;
}

/** Bestätigt eine zufällige Handynummer über /profil und den SMS-Code aus dem Test-Postfach. */
export async function verifyPhone(page: Page) {
  const digits = String(Math.floor(Math.random() * 1e8)).padStart(8, "0");
  await page.goto("/profil");
  await page.getByRole("form", { name: "Handynummer" }).locator("[name=phone]").fill(`0151 ${digits}`);
  await page.getByRole("button", { name: "Code per SMS senden" }).click();
  await expect(page.getByText("Code per SMS gesendet")).toBeVisible();
  await page.goto("/postfach");
  const sms = await page.locator("article", { hasText: `+49151${digits}` }).first().locator("p").textContent();
  await page.goto("/profil");
  await page.getByRole("form", { name: "Code bestätigen" }).locator("[name=code]").fill(sms!.match(/\d{6}/)![0]);
  await page.getByRole("button", { name: "Nummer bestätigen" }).click();
  await expect(page.getByText(`Handynummer bestätigt (endet auf ••${digits.slice(-2)})`)).toBeVisible();
}

/**
 * Registriert einen FRISCHEN Nutzer über das eine E-Mail-Feld, das Test-Postfach und die Willkommensseite.
 * So kommen sich parallel laufende E2E-Dateien nicht in die Quere (eigene Nutzer statt Seed-Nutzer).
 * `phone: true` bestätigt zusätzlich eine Handynummer (nötig für Notfall-/kurzfristige Anfragen); danach steht die Seite auf /profil.
 * `notfall: true` (Handwerker) setzt im Inserat das Häkchen „Notfälle“; danach steht die Seite auf /inserat.
 */
export async function registerAndLogin(
  browser: Browser,
  opts: { name: string; role: "kunde" | "handwerker"; trade?: string; plz?: string; phone?: boolean; notfall?: boolean },
  errors?: string[],
): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  if (errors) trackErrors(page, errors);
  const email = `${opts.name.toLowerCase().replace(/[^a-z0-9]+/g, ".")}.${Date.now()}${Math.floor(Math.random() * 1e6)}@example.com`;
  await page.goto("/");
  await page.locator("[name=email]").fill(email);
  await page.getByRole("button", { name: "Weiter" }).click();
  await expect(page.getByText("✉️")).toBeVisible();
  await page.goto("/postfach");
  const mail = page.locator("article", { hasText: email }).first();
  await page.goto((await mail.getByRole("link").getAttribute("href"))!);
  const form = page.getByRole("form", { name: "Konto anlegen" });
  await expect(form).toContainText(email);
  await form.locator("[name=role]").selectOption(opts.role);
  await form.locator("[name=name]").fill(opts.name);
  if (opts.trade) await form.locator("[name=trade]").fill(opts.trade);
  if (opts.plz) await form.locator("[name=plz]").fill(opts.plz);
  await form.getByRole("button", { name: "Los geht’s" }).click();
  await expect(page.getByText(`Angemeldet als ${opts.name}`)).toBeVisible();
  if (opts.phone) await verifyPhone(page);
  if (opts.notfall) {
    await page.goto("/inserat");
    await page.getByRole("form", { name: "Verfügbarkeit" }).locator("[name=notfall]").check();
    await page.getByRole("form", { name: "Verfügbarkeit" }).getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByText("✅ Verfügbarkeit gespeichert")).toBeVisible();
  }
  return page;
}

type Dringlichkeit = "notfall" | "kurzfristig" | "normal" | "spaet";

/** Öffnet über die Suche (überall, nach Gewerk) das Anfrageformular für den Handwerker. */
export async function anfrageFormular(page: Page, trade: string, name: string) {
  await page.goto(`/suche?gewerk=${encodeURIComponent(trade)}&ort=`);
  await folgen(page.getByRole("link", { name: `Anfragen: ${name}` }).first());
  await expect(page.getByRole("heading", { name: `Anfrage an ${name}` })).toBeVisible();
  return page.getByRole("form", { name: "Neue Anfrage" });
}

/** Kunde stellt eine Anfrage; die Dringlichkeit entsteht durch die angetippte Zeit. Liefert die Karte auf der Startseite. */
export async function anfragen(page: Page, o: { trade: string; name: string; text: string; urgency?: Dringlichkeit; foto?: () => Promise<void> }) {
  const form = await anfrageFormular(page, o.trade, o.name);
  await form.locator("[name=description]").fill(o.text);
  await o.foto?.();
  const urgency = o.urgency ?? "normal";
  if (urgency === "notfall") await form.locator("[name=notfall]").check();
  else await form.locator(`[data-dringlichkeit=${urgency}] input:enabled`).first().check();
  await expect(form.locator(`[data-wenn=${urgency}]`)).toBeVisible();
  await form.getByRole("button", { name: "Anfrage senden" }).click();
  await expect(page.getByText("✅ Anfrage gesendet")).toBeVisible();
  const card = page.locator("article", { hasText: o.text });
  await expect(card).toContainText("Termin: Handwerker ist dran");
  return card;
}

/** Klappt „Andere Zeiten“ auf der Karte auf, falls es zu ist. */
export async function andereZeiten(card: Locator) {
  const andere = card.locator("details.andere");
  if (!(await andere.evaluate((d: HTMLDetailsElement) => d.open))) await andere.locator("> summary").click();
  return andere;
}

/** Schlägt über „Eigene Zeit“ einen Termin vor (Berliner Ortszeit) – für feste Daten weit in der Zukunft. */
export async function eigeneZeit(card: Locator, start: string, end: string) {
  const andere = await andereZeiten(card);
  const form = card.getByRole("form", { name: "Eigene Zeit" });
  if (!(await form.isVisible())) await andere.locator("details > summary").click();
  await form.locator("[name=start]").fill(start);
  await form.locator("[name=end]").fill(end);
  await form.getByRole("button", { name: "Eigene Zeit vorschlagen" }).click();
}
