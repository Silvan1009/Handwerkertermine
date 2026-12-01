import { expect, test, type Page } from "@playwright/test";
import { anfrageFormular, anfragen, eigeneZeit, registerAndLogin } from "./helpers";

// Nur frische Nutzer (registerAndLogin), Termine im Oktober 2030.
const errors: string[] = [];
test.beforeEach(() => void (errors.length = 0));
test.afterEach(() => expect(errors).toEqual([]));

const HINT = "Dafür brauchst du eine bestätigte Handynummer";

async function requestCode(page: Page, phone: string) {
  await page.goto("/profil");
  await page.getByRole("form", { name: "Handynummer" }).locator("[name=phone]").fill(phone);
  await page.getByRole("button", { name: "Code per SMS senden" }).click();
}

test("ohne Nummer: Hinweis statt Absenden-Knopf → Nummer direkt auf der Anfrageseite bestätigen → Notfall-Anfrage klappt", async ({ browser }) => {
  const run = `${Date.now()}${Math.floor(Math.random() * 1e3)}`;
  const digits = run.slice(-8);
  const trade = `Telefontest${run}`;
  const text = `Heizung ausgefallen ${run}`;
  const hw = await registerAndLogin(browser, { name: "Telefon HW", role: "handwerker", trade, notfall: true }, errors);
  const kunde = await registerAndLogin(browser, { name: "Telefon Kundin", role: "kunde" }, errors);

  // Notfall und kurzfristig: Hinweis statt Absenden-Knopf; mit einer späteren Zeit ginge es sofort
  const form = await anfrageFormular(kunde, trade, "Telefon HW");
  const anfrageUrl = kunde.url();
  const senden = form.getByRole("button", { name: "Anfrage senden" });
  const erste = (u: string) => form.locator(`[data-dringlichkeit=${u}] input:enabled`).first();
  await form.locator("[name=notfall]").check();
  await expect(form.locator("[data-wenn=notfall]")).toContainText(HINT);
  await expect(senden).toBeHidden();
  await form.locator("[name=notfall]").uncheck();
  await erste("kurzfristig").check();
  await expect(form.locator("[data-wenn=kurzfristig]")).toContainText(HINT);
  await expect(senden).toBeHidden();
  await erste("normal").check();
  await expect(form.getByText(HINT).filter({ visible: true })).toHaveCount(0);
  await expect(senden).toBeVisible();

  // der Server prüft trotzdem: am Hinweis vorbei abgeschickt wird abgelehnt
  await erste("normal").uncheck();
  await form.locator("[name=description]").fill(text);
  await form.evaluate((f: HTMLFormElement) => f.requestSubmit(f.querySelector<HTMLButtonElement>("button.primary")));
  await expect(kunde.getByText("❌ Notfall- und kurzfristige Anfragen gehen nur mit bestätigter Handynummer")).toBeVisible();
  await expect(kunde).toHaveURL(/\/anfrage\?an=\d+/);
  await expect(form.locator("[name=description]")).toHaveValue(text); // die Eingaben bleiben erhalten
  await expect(erste("kurzfristig")).toBeChecked();

  // auch eine eigene Zeit morgen braucht die Nummer, eine spätere nicht
  await erste("kurzfristig").uncheck();
  const eigenerTag = async (u: string) =>
    form.locator("[name=eigenTag]").selectOption((await form.locator(`[name=eigenTag] [data-dringlichkeit=${u}] option`).first().getAttribute("value"))!);
  await eigenerTag("kurzfristig");
  await expect(form.locator("[data-wenn=kurzfristig]")).toContainText(HINT);
  await expect(senden).toBeHidden();
  await eigenerTag("normal");
  await expect(senden).toBeVisible();

  // Auf der Anfrageseite: Nummer eingeben → SMS im Test-Postfach → falscher Code → richtiger Code
  await kunde.goto(anfrageUrl);
  await kunde.getByRole("form", { name: "Handynummer" }).locator("[name=phone]").fill(`0151 ${digits.slice(0, 4)}-${digits.slice(4)}`);
  await kunde.getByRole("button", { name: "Code per SMS senden" }).click();
  await expect(kunde.getByText("✅ Code per SMS gesendet")).toBeVisible();
  await expect(kunde.getByText(`Code aus der SMS an ••${digits.slice(-2)}`)).toBeVisible();
  await kunde.goto("/postfach");
  const sms = kunde.locator("article", { hasText: `+49151${digits}` }).first();
  await expect(sms).toContainText("Bestätigungscode");
  const code = (await sms.locator("p").textContent())!.match(/\d{6}/)![0];

  await kunde.goto(anfrageUrl);
  const codeForm = kunde.getByRole("form", { name: "Code bestätigen" });
  await codeForm.locator("[name=code]").fill(code === "000000" ? "111111" : "000000");
  await codeForm.getByRole("button", { name: "Nummer bestätigen" }).click();
  await expect(kunde.getByText("❌ Falscher Code")).toBeVisible();
  await codeForm.locator("[name=code]").fill(code);
  await codeForm.getByRole("button", { name: "Nummer bestätigen" }).click();
  await expect(kunde.getByText("✅ Handynummer bestätigt", { exact: true })).toBeVisible(); // Meldung
  await expect(kunde).toHaveURL(/\/anfrage\?an=\d+/); // weiter geht es genau dort
  await kunde.goto("/profil");
  await expect(kunde.getByText(`✅ Handynummer bestätigt (endet auf ••${digits.slice(-2)})`)).toBeVisible();
  await expect(kunde.getByRole("form", { name: "Code bestätigen" })).toHaveCount(0);

  // jetzt geht die Notfall-Anfrage, kein Hinweis mehr
  await anfragen(kunde, { trade, name: "Telefon HW", text, urgency: "notfall" });
  await kunde.goto(anfrageUrl);
  await expect(kunde.getByText(HINT)).toHaveCount(0);

  // Handwerker bekommt sie und schlägt einen Termin im Oktober 2030 vor
  await hw.goto("/");
  const h = hw.locator("article", { hasText: text });
  await expect(h).toContainText("Notfall");
  await eigeneZeit(h, "2030-10-14T08:00", "2030-10-14T09:00");
  await expect(h.locator(".termine li")).toHaveCount(1);

  // dieselbe Nummer bei einem zweiten aktiven Konto → abgelehnt, keine SMS
  const zweite = await registerAndLogin(browser, { name: "Telefon Zweitkonto", role: "kunde" }, errors);
  await requestCode(zweite, `+49 151 ${digits}`);
  await expect(zweite.getByText("❌ Diese Nummer ist bereits bei einem anderen Konto hinterlegt")).toBeVisible();
  await expect(zweite.getByRole("form", { name: "Code bestätigen" })).toHaveCount(0);
});
