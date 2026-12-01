import { expect, test, type Page } from "@playwright/test";
import { andereZeiten, anfragen, eigeneZeit, registerAndLogin } from "./helpers";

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

  const k = await anfragen(kunde, { trade, name: "Ablauf Dachdeckerei", text });
  const h = hw.locator("article", { hasText: text });
  const andere = (card: typeof h) => card.getByRole("form", { name: "Andere Zeiten" });
  await expect(andere(k)).toBeHidden(); // zugeklappt, solange der Handwerker dran ist
  await hw.goto("/");
  await expect(h).toContainText("Termin: du bist dran");
  await expect(hw.getByRole("link", { name: "Anfragen (1)" })).toBeVisible(); // Zähler in der Navigation
  await expect(h.getByRole("form", { name: "Termin zusagen" })).toBeVisible();
  await expect(andere(h)).toBeHidden(); // erst die Wunschzeiten

  await eigeneZeit(h, "2030-12-02T08:00", "2030-12-02T10:00");
  await expect(h).toContainText("Termin: Kunde ist dran");
  await expect(hw.getByRole("link", { name: "Anfragen (1)" })).toHaveCount(0);
  await expect(h.getByRole("form", { name: "Termin zusagen" })).toHaveCount(0); // der Vorschlag ersetzt die Wunschzeit
  await expect(h).toContainText("Frühere Vorschläge (1)");

  await kunde.goto("/");
  await expect(k).toContainText("Termin: du bist dran");

  // alles abgelehnt → wieder der Handwerker, sein Formular steht offen
  await andereZeiten(k);
  await k.getByRole("button", { name: "Nur ablehnen" }).click();
  await expect(k).toContainText("Termin: Handwerker ist dran");
  await hw.goto("/");
  await expect(h).toContainText("Termin: du bist dran");
  await expect(andere(h)).toBeVisible();
  await eigeneZeit(h, "2030-12-03T08:00", "2030-12-03T10:00");
  await expect(h).toContainText("Termin: Kunde ist dran");
  await kunde.goto("/");
  await expect(k).toContainText("Termin: du bist dran");

  // Handybreite, mit offener Anfrage: nichts ragt über den Rand
  for (const page of [kunde, hw]) await page.setViewportSize({ width: 375, height: 812 });
  await kunde.goto(`/suche?gewerk=${trade}&ort=`);
  const anfrage = (await kunde.getByRole("link", { name: /^Anfragen: / }).getAttribute("href"))!;
  await kunde.goto("/postfach");
  const antwort = (await kunde.locator("article", { hasText: text }).first().getByRole("link").getAttribute("href"))!;
  for (const path of ["/profil", "/datenschutz", `/suche?gewerk=${trade}&ort=`, anfrage, antwort, "/"]) await passt(kunde, path);
  for (const path of ["/kalender", "/inserat", "/profil", "/"]) await passt(hw, path);

  await k.getByRole("button", { name: "Annehmen" }).click();
  await expect(k).toContainText("· bestätigt ·");
  await expect(k).not.toContainText("ist dran");
  await expect(k).not.toContainText("du bist dran");
  await hw.goto("/");
  await expect(h).not.toContainText("ist dran");
  await expect(h).not.toContainText("du bist dran");
});
