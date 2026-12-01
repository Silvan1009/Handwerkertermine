import { expect, test, type Page } from "@playwright/test";
import { folgen, registerAndLogin } from "./helpers";

// Nur frische Nutzer (registerAndLogin) – Seed-Nutzer bleiben unverändert.
const errors: string[] = [];
test.beforeEach(() => void (errors.length = 0));
test.afterEach(() => expect(errors).toEqual([]));

const form = (page: Page, name: string) => page.getByRole("form", { name, exact: true });

test("Handwerker pflegt Verfügbarkeit und Rabatte auf der Inseratsseite", async ({ browser }) => {
  const hw = await registerAndLogin(browser, { name: "Inserat HW", role: "handwerker", trade: "Dachdecker" }, errors);

  // Startseite: keine Einstellungsformulare mehr, ohne Anfragen ein Hinweis mit Link zum Inserat
  await expect(hw.locator("[name=notfall]")).toHaveCount(0);
  await expect(hw.getByRole("link", { name: "Inserat prüfen" })).toHaveAttribute("href", "/inserat");

  await folgen(hw.getByRole("link", { name: "🛠️ Inserat" }));
  await expect(hw).toHaveURL(/\/inserat$/);
  await expect(hw.getByRole("link", { name: "🛠️ Inserat" })).toHaveAttribute("aria-current", "page");

  const verfuegbar = form(hw, "Verfügbarkeit");
  await expect(verfuegbar).toContainText("Kunden sehen gerade: frei ab"); // ergibt sich aus dem Kalender
  await expect(verfuegbar.locator("select")).toHaveCount(0); // keine Ampeln mehr
  await verfuegbar.locator("[name=notfall]").check();
  await verfuegbar.locator("[name=maxPerDay]").fill("3");
  await verfuegbar.getByRole("button", { name: "Speichern" }).click();
  await expect(hw.getByText("✅ Verfügbarkeit gespeichert")).toBeVisible();
  await hw.goto("/inserat");
  await expect(verfuegbar.locator("[name=notfall]")).toBeChecked();
  await expect(verfuegbar.locator("[name=maxPerDay]")).toHaveValue("3");
  // ungültige Zahl (am Browser vorbei) → Fehler, nichts davon wird gespeichert
  await verfuegbar.evaluate((f: HTMLFormElement) => void (f.noValidate = true));
  await verfuegbar.locator("[name=notfall]").uncheck();
  await verfuegbar.locator("[name=maxPerDay]").fill("99");
  await verfuegbar.getByRole("button", { name: "Speichern" }).click();
  await expect(hw.getByText("❌ Termine pro Tag: ganze Zahl von 1 bis 50")).toBeVisible();
  await hw.goto("/inserat");
  await expect(verfuegbar.locator("[name=notfall]")).toBeChecked();
  await expect(verfuegbar.locator("[name=maxPerDay]")).toHaveValue("3");

  const preise = form(hw, "Rabatte & Aufschläge");
  await preise.locator("[name=notfall_value]").fill("50");
  await preise.locator("[name=notfall_mode]").selectOption("absolut");
  await preise.locator("[name=erstkunde_value]").fill("-10");
  await preise.getByRole("button", { name: "Speichern" }).click();
  await expect(hw.getByText("✅ Rabatte & Aufschläge gespeichert")).toBeVisible();
  await hw.goto("/inserat");
  await expect(preise.locator("[name=notfall_value]")).toHaveValue("50");
  await expect(preise.locator("[name=notfall_mode]")).toHaveValue("absolut");
  await expect(preise.locator("[name=erstkunde_value]")).toHaveValue("-10");

  // Aufschlag für Erstkunden ist nicht erlaubt → Fehler, gespeicherter Stand bleibt
  await preise.locator("[name=erstkunde_value]").fill("10");
  await preise.getByRole("button", { name: "Speichern" }).click();
  await expect(hw.getByText("❌ Erstkunde: nur Rabatte (negative Werte) erlaubt")).toBeVisible();
  await expect(preise.locator("[name=erstkunde_value]")).toHaveValue("-10");
});

test("Kunden und Abgemeldete werden von der Inseratsseite weggeleitet", async ({ browser }) => {
  const kunde = await registerAndLogin(browser, { name: "Inserat Kundin", role: "kunde" }, errors);
  await expect(kunde.getByRole("link", { name: "🛠️ Inserat" })).toHaveCount(0);
  await kunde.goto("/inserat");
  await expect(kunde).toHaveURL(/localhost:\d+\/$/);

  const anonym = await (await browser.newContext()).newPage();
  await anonym.goto("/inserat");
  await expect(anonym.getByRole("heading", { name: "Anmelden" })).toBeVisible();
});
