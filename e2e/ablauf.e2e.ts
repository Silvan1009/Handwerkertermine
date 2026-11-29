import { expect, test, type Page } from "@playwright/test";
import { registerAndLogin } from "./helpers";

// Nur frische Nutzer (registerAndLogin). Termine im Dezember 2030.
const errors: string[] = [];
test.beforeEach(() => void (errors.length = 0));
test.afterEach(() => expect(errors).toEqual([]));

/** Nichts ragt über den Rand: die Seite lässt sich nicht seitlich schieben. */
async function passt(page: Page, path: string) {
  await page.goto(path);
  const zuBreit = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(zuBreit, `${path} ragt über den Rand`).toBeLessThanOrEqual(0);
}

test("„Wer ist dran“ wechselt auf beiden Seiten, und am Handy passt alles auf den Bildschirm", async ({ browser }) => {
  const run = `${Date.now()}`;
  const trade = `Ablauf${run}`;
  const text = `Dachrinne undicht ${run} Regenfallrohrverbindungsstücksanierungsbedarfsmeldung`; // langes Wort: muss umbrechen
  const hw = await registerAndLogin(browser, { name: "Ablauf Dachdeckerei Oberhinterwiesenthaler und Söhne", role: "handwerker", trade }, errors);
  const kunde = await registerAndLogin(browser, { name: "Ablauf Kundin", role: "kunde" }, errors);

  await kunde.goto(`/?gewerk=${trade}`);
  await kunde.getByLabel(/Ablauf Dachdeckerei/).check();
  await kunde.fill("textarea", text);
  await kunde.selectOption("[name=urgency]", "normal");
  await kunde.getByRole("button", { name: "Anfrage senden" }).click();

  const k = kunde.locator("article", { hasText: text });
  const h = hw.locator("article", { hasText: text });
  await expect(k).toContainText("Termin: Handwerker ist dran");
  await expect(k.locator("[name=start]")).toBeHidden(); // Gegenvorschlag zugeklappt, solange der Handwerker dran ist
  await hw.goto("/");
  await expect(h).toContainText("Termin: du bist dran");
  await expect(h.locator("[name=start]")).toBeVisible(); // Vorschlagsformular offen

  await h.locator("[name=start]").fill("2030-12-02T08:00");
  await h.locator("[name=end]").fill("2030-12-02T10:00");
  await h.getByRole("button", { name: "Vorschlagen" }).click();
  await expect(h).toContainText("Termin: Kunde ist dran");
  await expect(h.locator("[name=start]")).toBeHidden();
  await h.locator("summary", { hasText: "Weiterer Vorschlag" }).click();
  await expect(h.locator("[name=start]")).toBeVisible();

  await kunde.goto("/");
  await expect(k).toContainText("Termin: du bist dran");

  // alles abgelehnt → wieder der Handwerker, sein Formular steht offen
  await k.getByRole("button", { name: "Alle Vorschläge ablehnen" }).click();
  await expect(k).toContainText("Termin: Handwerker ist dran");
  await hw.goto("/");
  await expect(h).toContainText("Termin: du bist dran");
  await h.locator("[name=start]").fill("2030-12-03T08:00");
  await h.locator("[name=end]").fill("2030-12-03T10:00");
  await h.getByRole("button", { name: "Vorschlagen" }).click();
  await expect(h).toContainText("Termin: Kunde ist dran");
  await kunde.goto("/");
  await expect(k).toContainText("Termin: du bist dran");

  // Handybreite, mit offener Anfrage: nichts ragt über den Rand
  for (const page of [kunde, hw]) await page.setViewportSize({ width: 375, height: 812 });
  for (const path of ["/profil", "/datenschutz", `/?gewerk=${trade}`]) await passt(kunde, path);
  for (const path of ["/kalender", "/inserat", "/profil", "/"]) await passt(hw, path);

  await k.getByRole("button", { name: "Annehmen" }).click();
  await expect(k).toContainText("· bestätigt ·");
  await expect(k).not.toContainText("ist dran");
  await expect(k).not.toContainText("du bist dran");
  await hw.goto("/");
  await expect(h).not.toContainText("ist dran");
  await expect(h).not.toContainText("du bist dran");
});
