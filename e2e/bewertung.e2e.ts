import { expect, test } from "@playwright/test";
import { anfrageFormular, anfragen, eigeneZeit, registerAndLogin } from "./helpers";

const errors: string[] = [];
test.beforeEach(() => void (errors.length = 0));
test.afterEach(() => expect(errors).toEqual([]));

const LOCK = "Notfall- und kurzfristige Anfragen sind vorübergehend gesperrt";

test("Bewertung ohne Annahme → Sperre + Mail → Einspruch → Handwerker nimmt zurück → Sperre weg", async ({ browser }) => {
  const run = `${Date.now()}`;
  const trade = `Bewertungstest${run}`;
  const text = `Keller unter Wasser ${run}`;
  const hw = await registerAndLogin(browser, { name: "Bewertung HW", role: "handwerker", trade, notfall: true }, errors);
  const kunde = await registerAndLogin(browser, { name: "Bewertung Kundin", role: "kunde", phone: true }, errors);

  // Kundin stellt eine Notfall-Anfrage
  const k = await anfragen(kunde, { trade, name: "Bewertung HW", text, urgency: "notfall" });
  /** Ist „Notfall“ gerade gesperrt? Dann ersetzt der Hinweis den Absenden-Knopf. */
  const notfallGesperrt = async (gesperrt: boolean) => {
    const form = await anfrageFormular(kunde, trade, "Bewertung HW");
    await form.locator("[name=notfall]").check();
    await expect(form.getByText(LOCK).filter({ visible: true })).toHaveCount(gesperrt ? 1 : 0);
    await expect(form.getByRole("button", { name: "Anfrage senden" })).toBeVisible({ visible: !gesperrt });
  };

  // Handwerker schlägt einen Termin im Juni 2030 vor (wird nie angenommen) und bewertet trotzdem: ❌
  await hw.goto("/");
  const h = hw.locator("article", { hasText: text });
  await expect(h).toContainText("Kunde bisher: Noch keine Bewertungen");
  await eigeneZeit(h, "2030-06-12T09:00", "2030-06-12T10:00");
  await expect(h.locator(".termine li")).toHaveCount(1);
  await h.getByRole("button", { name: "❌ stark übertrieben" }).click();
  await expect(h).toContainText("Einschätzung bewertet: ❌ stark übertrieben");
  await expect(h).toContainText("Vorschläge offen"); // nicht angenommen
  await expect(h.getByRole("button", { name: "👍 passend" })).toHaveCount(0); // nur einmal

  await expect(h).toContainText("Kunde bisher: 0 von 1 ohne Übertreibung · ⛔ dringende Anfragen gesperrt");

  // Kundin sieht Bewertung und Sperre, ein Notfall lässt sich nicht mehr absenden
  await kunde.goto("/");
  await expect(k).toContainText("Einschätzung bewertet: ❌ stark übertrieben");
  await expect(kunde.getByText(LOCK)).toBeVisible();
  await notfallGesperrt(true);
  await kunde.goto("/profil");
  await expect(kunde.getByText("Deine Dringlichkeitsangaben: 0 von 1 ohne Übertreibung · ⛔")).toBeVisible();

  // … und hat eine Mail mit Sperrhinweis
  await kunde.goto("/postfach");
  const mail = kunde.locator("article", { hasText: text }).filter({ hasText: "Deine Dringlichkeitsangabe wurde bewertet: ❌ stark übertrieben" });
  await expect(mail).toHaveCount(1);
  await expect(mail).toContainText(LOCK);

  // Einspruch: bis zur Entscheidung zählt die Bewertung nicht
  await kunde.goto("/");
  await k.locator("[name=reason]").fill("Das Wasser stand 20 cm hoch");
  await k.getByRole("button", { name: "Einspruch einlegen" }).click();
  await expect(k).toContainText("Einspruch offen: „Das Wasser stand 20 cm hoch“");
  await expect(k.getByRole("button", { name: "Einspruch einlegen" })).toHaveCount(0);
  await expect(kunde.getByText(LOCK)).toHaveCount(0);

  // Handwerker sieht den Einspruch samt Begründung und nimmt die Bewertung zurück
  await hw.goto("/");
  await expect(h).toContainText("Einspruch offen: „Das Wasser stand 20 cm hoch“");
  await h.getByRole("button", { name: "Bewertung zurücknehmen" }).click();
  await expect(h).toContainText("Einspruch erfolgreich – Bewertung zurückgenommen");
  await expect(h.locator(".titel s")).toHaveText("❌ stark übertrieben"); // durchgestrichen
  await expect(h.getByRole("button", { name: "Bewertung bestätigen" })).toHaveCount(0);

  // Sperre bleibt weg, Kundin bekommt eine Mail
  await kunde.goto("/");
  await expect(kunde.getByText(LOCK)).toHaveCount(0);
  await notfallGesperrt(false);
  await kunde.goto("/postfach");
  await expect(
    kunde.locator("article", { hasText: text }).filter({ hasText: "Einspruch erfolgreich: Bewertung HW hat die Bewertung zurückgenommen" }),
  ).toHaveCount(1);
});
