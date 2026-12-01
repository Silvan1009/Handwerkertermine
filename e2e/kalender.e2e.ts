import { expect, test, type Browser, type Page } from "@playwright/test";
import { sign } from "../src/accounts";
import { folgen } from "./helpers";

// Kalender von Weber Malerbetrieb (4) im März 2030 – kollidiert nicht mit flow.e2e.ts (nutzt 1 und 2).
const browserErrors: string[] = [];
test.beforeEach(() => void (browserErrors.length = 0));
test.afterEach(() => expect(browserErrors).toEqual([]));

async function loginAs(browser: Browser, uid: number) {
  const page = await (await browser.newContext()).newPage();
  page.on("pageerror", (e) => browserErrors.push(e.message));
  page.on("console", (m) => m.type() === "error" && browserErrors.push(m.text()));
  await page.goto(`/login?token=${sign("login", { uid }, "e2e-secret", 60_000)}`);
  await expect(page.getByText("Angemeldet als")).toBeVisible();
  return page;
}

const WEBER = 4;
const form = (page: Page, name: string) => page.getByRole("form", { name });
const entries = (page: Page) => page.locator("#eintraege li");
const day = (page: Page, tag: string) => page.locator(`[data-tag="${tag}"]`);
const count = (page: Page, tag: string) => day(page, tag).locator("small"); // „n“ bzw. „n/max“ in der Zelle

/** Ein Tipp: Tag öffnen und „Vormittag“, „Nachmittag“ oder „Ganzer Tag“ antippen. */
async function blockieren(page: Page, tag: string, knopf: string) {
  await page.goto(`/kalender?tag=${tag}`);
  await form(page, "Blockieren").getByRole("button", { name: knopf }).click();
  await expect(page.getByText("✅ Blocker eingetragen")).toBeVisible();
}

async function eintrag(page: Page, tag: string, o: { kind: string; von?: string; bis?: string; bisTag?: string; titel: string }) {
  await page.goto(`/kalender?tag=${tag}`);
  await page.locator("summary", { hasText: "Termin, Uhrzeit oder Urlaub" }).click();
  const f = form(page, "Eintrag");
  await f.locator("[name=kind]").selectOption(o.kind);
  if (o.von) await f.locator("[name=von]").fill(o.von);
  if (o.bis) await f.locator("[name=bis]").fill(o.bis);
  if (o.bisTag) await f.locator("[name=bisTag]").fill(o.bisTag);
  await f.locator("[name=title]").fill(o.titel);
  await f.getByRole("button", { name: "Eintragen" }).click();
}
const extern = (page: Page, tag: string, von: string, bis: string, titel: string) => eintrag(page, tag, { kind: "extern", von, bis, titel });

test("Kalender öffnen über die Startseite", async ({ browser }) => {
  const hw = await loginAs(browser, WEBER);
  await folgen(hw.getByRole("link", { name: "📅 Kalender" }));
  await expect(hw.getByRole("heading", { name: "📅 Kalender" })).toBeVisible();
  await expect(hw.locator("[data-tag]").first()).toBeVisible(); // Monatsraster
  // Monat blättern behält den gewählten Tag
  await hw.goto("/kalender?tag=2030-03-11");
  await expect(hw.getByText("März 2030")).toBeVisible();
  await folgen(hw.getByRole("link", { name: "Nächster Monat" }));
  await expect(hw.getByText("April 2030")).toBeVisible();
  await expect(hw.getByRole("heading", { name: "Montag, 11.03.2030" })).toBeVisible();
});

test("Blocker: mit einem Tipp ganzer Tag oder Vormittag, dazu eigene Stunden und Urlaub über mehrere Tage", async ({ browser }) => {
  const hw = await loginAs(browser, WEBER);

  await blockieren(hw, "2030-03-11", "Ganzer Tag");
  for (const b of await form(hw, "Blockieren").getByRole("button").all()) await expect(b).toBeDisabled(); // schon blockiert
  await expect(entries(hw)).toHaveCount(1);
  await expect(entries(hw).first()).toContainText("🚫 ganzer Tag");
  await expect(day(hw, "2030-03-11")).toContainText("🚫");
  await expect(day(hw, "2030-03-10")).not.toContainText("🚫"); // endet um Mitternacht, nicht am Vortag

  await blockieren(hw, "2030-03-12", "Vormittag");
  await expect(form(hw, "Blockieren").getByRole("button", { name: "Vormittag" })).toBeDisabled();
  await expect(form(hw, "Blockieren").getByRole("button", { name: "Nachmittag" })).toBeEnabled();
  await expect(entries(hw).first()).toContainText("🚫 08:00–12:00");
  await expect(day(hw, "2030-03-12")).toContainText("🚫");

  await eintrag(hw, "2030-03-13", { kind: "blocker", von: "14:00", bis: "15:30", titel: "Arzt" });
  await expect(entries(hw).first()).toContainText("🚫 14:00–15:30 Arzt");

  await eintrag(hw, "2030-03-25", { kind: "blocker", bisTag: "2030-03-28", titel: "Urlaub" });
  await expect(hw.getByText("✅ Blocker eingetragen")).toBeVisible();
  for (const d of ["25", "26", "27", "28"]) await expect(day(hw, `2030-03-${d}`)).toContainText("🚫");
  for (const d of ["24", "29"]) await expect(day(hw, `2030-03-${d}`)).not.toContainText("🚫");
  await eintrag(hw, "2030-03-30", { kind: "blocker", von: "14:00", titel: "unvollständig" });
  await expect(hw.getByText("❌ Bitte Uhrzeit von und bis angeben")).toBeVisible();

  // Ansicht bleibt nach dem Neuladen erhalten
  await hw.goto("/kalender?tag=2030-03-11");
  await expect(entries(hw).first()).toContainText("ganzer Tag");
});

test("Externer Termin anlegen und Termine pro Tag setzen", async ({ browser }) => {
  const hw = await loginAs(browser, WEBER);

  await extern(hw, "2030-03-14", "09:00", "11:00", "Frau Meier (telefonisch)");
  await expect(hw.getByText("✅ Externer Termin eingetragen")).toBeVisible();
  await expect(entries(hw).first()).toContainText("📒 09:00–11:00 Frau Meier (telefonisch)");
  await expect(count(hw, "2030-03-14")).toHaveText("1");

  // „Termine pro Tag“ wird im Inserat eingestellt
  const maxProTag = async (n: string) => {
    await hw.goto("/inserat");
    await form(hw, "Verfügbarkeit").locator("[name=maxPerDay]").fill(n);
    await form(hw, "Verfügbarkeit").getByRole("button", { name: "Speichern" }).click();
    await expect(hw.getByText("✅ Verfügbarkeit gespeichert")).toBeVisible();
    await expect(form(hw, "Verfügbarkeit").locator("[name=maxPerDay]")).toHaveValue(n);
    await hw.goto("/kalender?tag=2030-03-14");
  };
  await maxProTag("2");
  await expect(count(hw, "2030-03-14")).toHaveText("1/2");
  await expect(count(hw, "2030-03-15")).toHaveText("0/2");

  // leer = unbegrenzt
  await maxProTag("");
  await expect(count(hw, "2030-03-14")).toHaveText("1");

  // Ende vor Beginn → Fehlermeldung, nichts gespeichert
  await extern(hw, "2030-03-14", "12:00", "11:00", "verkehrt");
  await expect(hw.getByText("❌ Ende muss nach Beginn liegen")).toBeVisible();
  await expect(entries(hw)).toHaveCount(1);
});

test("Eintrag löschen", async ({ browser }) => {
  const hw = await loginAs(browser, WEBER);
  await extern(hw, "2030-03-20", "10:00", "11:00", "Wegwerftermin");
  await expect(entries(hw)).toHaveCount(1);
  await entries(hw).first().getByRole("button", { name: "Löschen" }).click();
  await expect(hw.getByText("✅ Eintrag gelöscht")).toBeVisible();
  await expect(entries(hw)).toHaveCount(0);
  await expect(hw.getByText("Keine Einträge.")).toBeVisible();
  await expect(hw.getByRole("heading", { name: "Mittwoch, 20.03.2030" })).toBeVisible(); // bleibt auf dem Tag
});

test("Kunden und Abgemeldete werden vom Kalender weggeleitet", async ({ browser }) => {
  const kunde = await loginAs(browser, 1);
  await expect(kunde.getByRole("link", { name: "📅 Kalender" })).toHaveCount(0);
  await kunde.goto("/kalender");
  await expect(kunde).toHaveURL(/localhost:3200\/$/);
  await expect(kunde.getByText("Angemeldet als")).toBeVisible();

  const anonym = await (await browser.newContext()).newPage();
  await anonym.goto("/kalender");
  await expect(anonym.getByRole("heading", { name: "Anmelden" })).toBeVisible();
});
