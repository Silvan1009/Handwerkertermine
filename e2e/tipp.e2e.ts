import { expect, test, type Locator } from "@playwright/test";
import { andereZeiten, anfrageFormular, anfragen, registerAndLogin, trackErrors } from "./helpers";

// „Die App fragt nie, was sie selbst weiß“: antippen statt eintippen. Nur frische Nutzer, Zeiten relativ zu heute.
const errors: string[] = [];
test.beforeEach(() => void (errors.length = 0));
test.afterEach(() => expect(errors).toEqual([]));

const unique = () => `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
const zusage = (card: Locator) => card.getByRole("form", { name: "Termin zusagen" });
const dauer = (card: Locator, name: string) => card.getByRole("radio", { name });
const uhrzeiten = (card: Locator) => zusage(card).getByRole("button").filter({ visible: true });

test("ein Tipp, und der Termin steht – ohne ein Datum einzutippen", async ({ browser }) => {
  const id = unique(), trade = `Tipp${id}`, text = `Regal aufbauen ${id}`;
  const hw = await registerAndLogin(browser, { name: "Tipp HW", role: "handwerker", trade }, errors);
  const kunde = await registerAndLogin(browser, { name: "Tipp Kundin", role: "kunde" }, errors);
  const k = await anfragen(kunde, { trade, name: "Tipp HW", text });

  await hw.goto("/");
  const h = hw.locator("article", { hasText: text });
  await expect(dauer(h, "2 Stunden")).toBeChecked();
  await expect(uhrzeiten(h)).toHaveText(["08:00", "09:00", "10:00"]); // Vormittag, 2 Stunden
  await dauer(h, "4 Stunden").check();
  await expect(uhrzeiten(h)).toHaveText(["08:00"]);
  await dauer(h, "2 Stunden").check();
  // Enter auf der Dauer schickt nichts ab – weder eine Zusage noch einen leeren Vorschlag (der brächte eine Fehlermeldung)
  const posts: string[] = [];
  hw.on("request", (r) => r.method() === "POST" && posts.push(r.url()));
  await dauer(h, "2 Stunden").press("Enter");
  await hw.waitForTimeout(500);
  expect(posts).toEqual([]);
  await expect(h).toContainText("Termin: du bist dran");

  await uhrzeiten(h).nth(1).click(); // der eine Tipp
  await expect(h).toContainText("· bestätigt ·");
  await expect(h.locator(".termine li")).toHaveCount(1);
  await expect(h.locator(".gewaehlt")).toContainText("09:00 – 11:00");
  await kunde.goto("/");
  await expect(k).toContainText("· bestätigt ·");
  await expect(k.locator(".gewaehlt")).toContainText("09:00 – 11:00");
});

test("die Dringlichkeit folgt der spätesten Zeit: Anzeige und gespeicherter Wert stimmen überein", async ({ browser }) => {
  const id = unique(), trade = `Dringend${id}`;
  await registerAndLogin(browser, { name: "Dringend HW", role: "handwerker", trade, notfall: true }, errors);
  const kunde = await registerAndLogin(browser, { name: "Dringend Kundin", role: "kunde", phone: true }, errors);
  const form = await anfrageFormular(kunde, trade, "Dringend HW");
  const erste = (u: string) => form.locator(`[data-dringlichkeit=${u}] input:enabled`).first();
  const senden = form.getByRole("button", { name: "Anfrage senden" });
  /** Genau eine Zeile ist sichtbar. */
  const zeigt = async (wenn: string) => {
    await expect(form.locator("[data-wenn]").filter({ visible: true })).toHaveCount(1);
    await expect(form.locator(`[data-wenn=${wenn}]`)).toBeVisible();
  };

  await zeigt("nichts");
  await expect(senden).toBeHidden();
  await erste("kurzfristig").check();
  await zeigt("kurzfristig");
  await expect(form.getByText("Hat es mehr Zeit? Tippe auch spätere Zeiten an.")).toBeVisible();
  await erste("spaet").check();
  await zeigt("spaet");
  await erste("normal").check();
  await zeigt("spaet"); // die späteste zählt, nicht die zuletzt angetippte
  await erste("spaet").uncheck();
  await zeigt("normal");
  // Eigene Zeit: ab morgen und auch am Wochenende wählbar, zählt genauso mit
  const eigen = form.locator("[name=eigenTag]");
  await expect(form.locator("[name=eigenVon]")).toBeHidden();
  await expect(form.locator("input[type=datetime-local]")).toHaveCount(0); // nichts einzutippen, also nichts Ungültiges
  await eigen.selectOption((await eigen.locator("[data-dringlichkeit=spaet] option").first().getAttribute("value"))!);
  await zeigt("spaet");
  await expect(form.locator("[name=eigenVon]")).toBeVisible();
  await form.locator("[name=notfall]").check();
  await zeigt("notfall");
  await expect(erste("normal")).toBeHidden();
  await form.locator("[name=notfall]").uncheck();
  await zeigt("spaet");
  await eigen.selectOption("");
  await zeigt("normal");
  await expect(senden).toBeVisible();

  const label = { notfall: "Notfall", kurzfristig: "Kurzfristig (1–3 Tage)", normal: "Normal (4–10 Tage)", spaet: "Später (ab 11 Tagen)" };
  for (const urgency of ["notfall", "kurzfristig", "normal", "spaet"] as const) {
    const card = await anfragen(kunde, { trade, name: "Dringend HW", text: `Auftrag ${urgency} ${id}`, urgency });
    await expect(card.locator(".titel")).toContainText(`· ${label[urgency]}`);
  }
});

test("ein Tipp im Kalender macht den Halbtag für Kunden „belegt“ und ändert „frei ab“", async ({ browser }) => {
  const id = unique(), trade = `Frei${id}`;
  const hw = await registerAndLogin(browser, { name: "Frei HW", role: "handwerker", trade }, errors);
  const kunde = await registerAndLogin(browser, { name: "Frei Kundin", role: "kunde" }, errors);
  const form = await anfrageFormular(kunde, trade, "Frei HW");
  const erste = form.locator("[name=zeit]").first();
  await expect(erste).toBeEnabled();
  await expect(erste).toHaveAccessibleName(/Vormittag$/);
  const tag = new Date((await erste.getAttribute("value"))!.split("/")[0]).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
  const datum = `${tag.slice(8)}.${tag.slice(5, 7)}.`;

  const treffer = async () => {
    await kunde.goto(`/suche?gewerk=${trade}&ort=`);
    return kunde.locator("article");
  };
  await expect(await treffer()).toContainText(`${datum}, vormittags`);
  await hw.goto(`/kalender?tag=${tag}`);
  await hw.getByRole("form", { name: "Blockieren" }).getByRole("button", { name: "Vormittag" }).click();
  await expect(hw.getByText("✅ Blocker eingetragen")).toBeVisible();
  await expect(await treffer()).toContainText(`${datum}, nachmittags`);
  await hw.goto("/inserat");
  await expect(hw.getByRole("form", { name: "Verfügbarkeit" })).toContainText(`${datum}, nachmittags`); // sieht, was Kunden sehen

  await anfrageFormular(kunde, trade, "Frei HW");
  await expect(erste).toBeDisabled();
  await expect(erste).toHaveAccessibleName(/Vormittag belegt$/);
  await expect(form.locator("[name=zeit]").nth(1)).toBeEnabled();

  // Urlaub mit Enddatum: ein Eintrag, überall ausgebucht
  await hw.goto(`/kalender?tag=${tag}`);
  await hw.locator("summary", { hasText: "Termin, Uhrzeit oder Urlaub" }).click();
  const eintrag = hw.getByRole("form", { name: "Eintrag" });
  await eintrag.locator("[name=kind]").selectOption("blocker");
  await eintrag.locator("[name=bisTag]").fill(new Date(Date.parse(`${tag}T12:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10));
  await eintrag.locator("[name=title]").fill("Geheime Kur");
  await eintrag.getByRole("button", { name: "Eintragen" }).click();
  await expect(hw.getByText("✅ Blocker eingetragen")).toBeVisible();
  await expect(await treffer()).toContainText("in den nächsten 3 Wochen ausgebucht");
  await anfrageFormular(kunde, trade, "Frei HW");
  await expect(form.locator("[name=zeit]:enabled")).toHaveCount(0);
  expect(await kunde.content()).not.toContain("Geheime Kur");
});

test("passt nichts: mehrere Zeiten auf einmal vorschlagen – nur die der gewählten Dauer zählen", async ({ browser }) => {
  const id = unique(), trade = `Andere${id}`, text = `Tür klemmt ${id}`;
  const hw = await registerAndLogin(browser, { name: "Andere HW", role: "handwerker", trade }, errors);
  const kunde = await registerAndLogin(browser, { name: "Andere Kundin", role: "kunde" }, errors);
  const k = await anfragen(kunde, { trade, name: "Andere HW", text });

  // Handwerker hakt eine 1-Stunden-Zeit an, wechselt auf 4 Stunden und hakt dort zwei an
  await hw.goto("/");
  const h = hw.locator("article", { hasText: text });
  await andereZeiten(h);
  const form = h.getByRole("form", { name: "Andere Zeiten" });
  const kacheln = form.getByRole("checkbox").filter({ visible: true });
  await dauer(h, "1 Stunde").check();
  await expect(kacheln).toHaveCount(6);
  await kacheln.first().check();
  await dauer(h, "4 Stunden").check();
  await kacheln.nth(0).check();
  await kacheln.nth(1).check();
  await expect(h.locator("[name=zeit]:checked")).toHaveCount(3); // eine davon unsichtbar
  await form.getByRole("button", { name: "Stattdessen vorschlagen" }).click();
  await expect(h).toContainText("Termin: Kunde ist dran");
  await expect(h.locator(".termine li")).toHaveCount(2);
  await expect(dauer(h, "4 Stunden")).toBeChecked(); // die App merkt sich die Dauer

  // eine Mail für beide Zeiten
  await kunde.goto("/postfach");
  await expect(kunde.locator("article", { hasText: text }).filter({ hasText: "Neue Terminvorschläge von Andere HW" })).toHaveCount(1);

  // Kundin: passt auch nicht → zwei Halbtage zurück → Handwerker sagt mit einem Tipp zu
  await kunde.goto("/");
  await expect(k.getByRole("button", { name: "Annehmen" })).toHaveCount(2);
  await andereZeiten(k);
  const halbtage = k.locator("[data-dringlichkeit=spaet] input:enabled");
  await halbtage.nth(0).check();
  await halbtage.nth(1).check();
  await k.getByRole("button", { name: "Stattdessen vorschlagen" }).click();
  await expect(k).toContainText("Termin: Handwerker ist dran");
  await expect(k.locator(".termine li")).toHaveCount(2); // nur die eigenen – die des Handwerkers sind ersetzt
  await expect(k).toContainText("Frühere Vorschläge (3)");

  await hw.goto("/");
  await uhrzeiten(h).first().click();
  await expect(h).toContainText("· bestätigt ·");
});

test("aus der Mail antworten: ohne Anmeldung, mit Foto – und nur diese Anfrage", async ({ browser }) => {
  const id = unique(), trade = `Mail${id}`, text = `Waschbecken undicht ${id}`;
  await registerAndLogin(browser, { name: "Mail HW", role: "handwerker", trade }, errors);
  const kunde = await registerAndLogin(browser, { name: "Mail Kundin", role: "kunde" }, errors);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const foto = async () => {
    await kunde.locator("[name=images]").setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: png });
    await kunde.waitForFunction(() => (document.querySelector("[name=images]") as HTMLInputElement).files?.[0]?.type === "image/jpeg");
  };
  const fremd = await anfragen(kunde, { trade, name: "Mail HW", text: `Andere Anfrage ${id}`, foto });
  const fremdesFoto = (await fremd.locator("img").getAttribute("src"))!;
  const k = await anfragen(kunde, { trade, name: "Mail HW", text, foto });

  // frischer Browser ohne Sitzung
  const gast = await (await browser.newContext()).newPage();
  trackErrors(gast, errors);
  await gast.goto("/postfach");
  const link = (await gast.locator("article", { hasText: text }).getByRole("link").getAttribute("href"))!;
  expect(link).toContain("/antwort/");
  const antwort = await gast.goto(link);
  expect(antwort!.headers()["referrer-policy"]).toBe("same-origin"); // nie an andere Seiten
  await expect(gast.locator("meta[name=robots]")).toHaveAttribute("content", /noindex/);
  await expect(gast.getByText("Du antwortest als Mail HW")).toBeVisible();
  const card = gast.locator("article");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("Termin: du bist dran"); // das Öffnen hat nichts geändert
  await expect.poll(() => card.locator("img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1);
  for (const knopf of ["Stornieren", "👍 passend", "Einspruch einlegen"]) await expect(gast.getByRole("button", { name: knopf })).toHaveCount(0);

  // der Schlüssel öffnet nur die Fotos dieser Anfrage und meldet nicht an
  const src = (await card.locator("img").getAttribute("src"))!;
  const key = src.split("?")[1];
  const bild = await gast.request.get(src);
  expect([bild.status(), bild.headers()["cache-control"], bild.headers()["referrer-policy"]]).toEqual([200, "private, no-store", "no-referrer"]);
  expect((await gast.request.get(`${fremdesFoto}?${key}`)).status()).toBe(404);
  expect((await gast.request.get(fremdesFoto)).status()).toBe(401);
  expect((await gast.request.get(`${src.split("?")[0]}?key=quatsch`)).status()).toBe(401);
  expect(await gast.context().cookies()).toEqual([]);
  await gast.goto("/profil");
  await expect(gast.getByRole("heading", { name: "Anmelden oder registrieren" })).toBeVisible();

  // Ein Formular für eine andere Anfrage geht mit diesem Link nicht durch
  await gast.goto(link);
  await card.locator("form[aria-label='Termin zusagen'] [name=requestId]").evaluate((i: HTMLInputElement) => void (i.value = `${Number(i.value) - 1}`));
  await uhrzeiten(card).first().click();
  await expect(gast.getByText("❌ Dieser Link ist ungültig oder abgelaufen")).toBeVisible();

  // ein Tipp, und der Termin steht – auch wenn im selben Browser jemand anderes angemeldet ist
  await kunde.goto(link);
  await expect(kunde.getByText("Du antwortest als Mail HW")).toBeVisible();
  await uhrzeiten(kunde.locator("article")).first().click();
  await expect(kunde).toHaveURL(/\/antwort\//);
  await expect(kunde.locator("article")).toContainText("· bestätigt ·");
  await kunde.goto("/");
  await expect(k).toContainText("· bestätigt ·");
  await expect(fremd).toContainText("Termin: Handwerker ist dran"); // unverändert

  await gast.goto("/antwort/quatsch");
  await expect(gast.getByText("Dieser Link ist ungültig oder abgelaufen")).toBeVisible();
  await expect(gast.getByRole("button", { name: "Weiter" })).toBeVisible();
});

test("der Antwort-Link funktioniert auch ohne JavaScript", async ({ browser }) => {
  const id = unique(), trade = `Ohnejs${id}`, text = `Lampe anschließen ${id}`;
  await registerAndLogin(browser, { name: "Ohnejs HW", role: "handwerker", trade }, errors);
  const kunde = await registerAndLogin(browser, { name: "Ohnejs Kundin", role: "kunde" }, errors);
  await anfragen(kunde, { trade, name: "Ohnejs HW", text });
  const gast = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
  await gast.goto("/postfach");
  await gast.goto((await gast.locator("article", { hasText: text }).getByRole("link").getAttribute("href"))!);
  await uhrzeiten(gast.locator("article")).first().click();
  await expect(gast.locator("article")).toContainText("· bestätigt ·");
});

test("ein Feld für Anmelden und Registrieren; ein alter Registrierungslink meldet nur an", async ({ browser }) => {
  const email = `feld.${unique()}@example.com`;
  const page = await (await browser.newContext()).newPage();
  trackErrors(page, errors);
  const anfordern = async () => {
    await page.goto("/");
    await page.locator("[name=email]").fill(email);
    await page.getByRole("button", { name: "Weiter" }).click();
    await expect(page.getByText("✉️ Der Link ist unterwegs")).toBeVisible(); // gleich für neue und bekannte Adressen
    await page.goto("/postfach");
    return (await page.locator("article", { hasText: email }).first().getByRole("link").getAttribute("href"))!;
  };
  const registrieren = await anfordern();
  await page.goto(registrieren);
  const form = page.getByRole("form", { name: "Konto anlegen" });
  await expect(form.locator("[name=trade]")).toBeHidden();
  await form.locator("[name=role]").selectOption("handwerker");
  await form.locator("[name=name]").fill("Feld HW");
  await form.getByRole("button", { name: "Los geht’s" }).click();
  await expect(page.getByText("❌ Gewerk fehlt")).toBeVisible();
  await form.locator("[name=role]").selectOption("kunde");
  await form.locator("[name=name]").fill("Feld Kundin");
  await form.getByRole("button", { name: "Los geht’s" }).click();
  await expect(page.getByText("Angemeldet als Feld Kundin")).toBeVisible();

  await page.context().clearCookies();
  for (const link of [registrieren, await anfordern()]) {
    await page.context().clearCookies();
    await page.goto(link);
    await page.getByRole("button", { name: "Jetzt anmelden" }).click(); // das Öffnen allein meldet nicht an
    await expect(page.getByText("Angemeldet als Feld Kundin")).toBeVisible();
  }
  await page.context().clearCookies();
  await page.goto("/willkommen?token=quatsch");
  await expect(page.getByText("❌ Link ungültig oder abgelaufen")).toBeVisible();
});

test("ein Foto, das vor dem Laden von React ausgewählt wurde, wird trotzdem verkleinert", async ({ browser }) => {
  const id = unique(), trade = `Foto${id}`;
  await registerAndLogin(browser, { name: "Foto HW", role: "handwerker", trade }, errors);
  const kunde = await registerAndLogin(browser, { name: "Foto Kundin", role: "kunde" }, errors);
  await anfrageFormular(kunde, trade, "Foto HW");
  let weiter = () => {};
  const warten = new Promise<void>((r) => (weiter = r));
  await kunde.route(/\/_next\/static\/.*\.js/, async (route) => {
    await warten; // langsames Netz: Die Seite ist da, das JavaScript noch nicht
    await route.continue();
  });
  await kunde.goto(kunde.url(), { waitUntil: "commit" });
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  await kunde.locator("[name=images]").setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: png });
  weiter();
  const typ = () => kunde.locator("[name=images]").evaluate((i: HTMLInputElement) => i.files?.[0]?.type);
  await expect.poll(typ, { timeout: 15_000 }).toBe("image/jpeg");
});

test("zu viele oder durchsichtige Fotos: höchstens 5, mit Hinweis, auf Weiß verkleinert", async ({ browser }) => {
  const id = unique(), trade = `Viele${id}`;
  await registerAndLogin(browser, { name: "Viele HW", role: "handwerker", trade }, errors);
  const kunde = await registerAndLogin(browser, { name: "Viele Kundin", role: "kunde" }, errors);
  const form = await anfrageFormular(kunde, trade, "Viele HW");
  const leer = await kunde.evaluate(async () => {
    const blob = await new OffscreenCanvas(4, 4).convertToBlob({ type: "image/png" }); // vollständig durchsichtig – ohne getContext schlüge das fehl
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }).catch(() => null);
  const png = leer ? Buffer.from(leer) : Buffer.from(await kunde.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 4;
    return c.toDataURL("image/png").split(",")[1];
  }), "base64");
  const input = kunde.locator("[name=images]");
  await input.setInputFiles(Array.from({ length: 6 }, (_, i) => ({ name: `f${i}.png`, mimeType: "image/png", buffer: png })));
  await expect(form.getByText("Nur die ersten 5 Fotos wurden übernommen.")).toBeVisible();
  expect(await input.evaluate((i: HTMLInputElement) => i.files!.length)).toBe(5);
  const pixel = await input.evaluate(async (i: HTMLInputElement) => {
    const g = new OffscreenCanvas(4, 4).getContext("2d")!;
    g.drawImage(await createImageBitmap(i.files![0]), 0, 0);
    return Array.from(g.getImageData(1, 1, 1, 1).data);
  });
  expect(pixel).toEqual([255, 255, 255, 255]); // nicht schwarz
});

test("eigene Zeit am Wochenende: wird angefragt und mit einem Tipp zugesagt", async ({ browser }) => {
  const id = unique(), trade = `Samstag${id}`, text = `Zaun streichen ${id}`;
  const hw = await registerAndLogin(browser, { name: "Samstag HW", role: "handwerker", trade }, errors);
  const kunde = await registerAndLogin(browser, { name: "Samstag Kundin", role: "kunde" }, errors);
  const form = await anfrageFormular(kunde, trade, "Samstag HW");
  await form.locator("[name=description]").fill(text);
  const samstag = (await form.locator("[name=eigenTag] [data-dringlichkeit=spaet] option").evaluateAll(
    (os) => os.map((o) => (o as HTMLOptionElement).value).find((v) => new Date(`${v}T12:00Z`).getUTCDay() === 6)))!;
  await form.locator("[name=eigenTag]").selectOption(samstag);
  await form.locator("[name=eigenVon]").selectOption("20:00");
  await form.locator("[name=eigenDauer]").selectOption("240"); // bis Mitternacht: zählt noch zum selben Tag
  await form.getByRole("button", { name: "Anfrage senden" }).click();
  await expect(kunde.locator("article", { hasText: text })).toContainText("Wunschzeit Sa.");
  await hw.goto("/");
  const h = hw.locator("article", { hasText: text });
  await expect(uhrzeiten(h)).toHaveText(["20:00", "21:00", "22:00"]);
  await uhrzeiten(h).first().click();
  await expect(h.locator(".gewaehlt")).toContainText("20:00 – 22:00");
});

test("geht beim Absenden etwas schief, bleiben Text und Zeiten erhalten", async ({ browser }) => {
  const id = unique(), trade = `Entwurf${id}`, text = `Parkett „schleifen“ & ölen ${id}`;
  const hw = await registerAndLogin(browser, { name: "Entwurf HW", role: "handwerker", trade }, errors);
  const kunde = await registerAndLogin(browser, { name: "Entwurf Kundin", role: "kunde" }, errors);
  const form = await anfrageFormular(kunde, trade, "Entwurf HW");
  const formularUrl = kunde.url();
  const senden = form.getByRole("button", { name: "Anfrage senden" });
  const normal = form.locator("[data-dringlichkeit=normal] input");
  const tag = (await form.locator("[name=eigenTag] [data-dringlichkeit=spaet] option").nth(2).getAttribute("value"))!;

  // Über Mitternacht offen geblieben: Die angezeigte Dringlichkeit stimmt vielleicht nicht mehr → noch einmal prüfen lassen
  await form.locator("[name=description]").fill(text);
  await normal.nth(0).check();
  await normal.nth(1).check();
  await form.locator("[name=eigenTag]").selectOption(tag);
  await form.locator("[name=eigenVon]").selectOption("09:00");
  await form.locator("[name=eigenDauer]").selectOption("60");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  await form.locator("[name=images]").setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: png });
  await form.locator("[name=heute]").evaluate((i: HTMLInputElement) => void (i.value = "2020-01-01"));
  await senden.click();
  await expect(kunde.getByText("❌ Inzwischen hat ein neuer Tag begonnen")).toBeVisible();
  await expect(kunde.getByText("Bitte wähle die Fotos neu aus.")).toBeVisible();
  const erhalten = async () => {
    await expect(form.locator("[name=description]")).toHaveValue(text);
    await expect(form.locator("[name=eigenTag]")).toHaveValue(tag);
    await expect(form.locator("[name=eigenVon]")).toHaveValue("09:00");
    await expect(form.locator("[name=eigenDauer]")).toHaveValue("60");
  };
  await erhalten();
  await expect(normal.nth(0)).toBeChecked();
  await expect(normal.nth(1)).toBeChecked();
  await expect(normal.nth(2)).not.toBeChecked();

  // Der Handwerker blockiert inzwischen einen der Halbtage: neutrale Meldung, der Rest bleibt
  const halbtag = new Date((await normal.nth(0).getAttribute("value"))!.split("/")[0]).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
  await hw.goto(`/kalender?tag=${halbtag}`);
  await hw.getByRole("form", { name: "Blockieren" }).getByRole("button", { name: "Vormittag" }).click();
  await expect(hw.getByText("✅ Blocker eingetragen")).toBeVisible();
  await senden.click();
  await expect(kunde.getByText("❌ Dieser Zeitraum ist nicht frei")).toBeVisible();
  await erhalten();
  await expect(normal.nth(0)).toBeDisabled();
  await expect(normal.nth(0)).not.toBeChecked();
  await expect(normal.nth(1)).toBeChecked();

  // jetzt klappt es – und der Entwurf ist danach weg
  await senden.click();
  await expect(kunde.getByText("✅ Anfrage gesendet")).toBeVisible();
  await expect(kunde.locator("article", { hasText: text })).toContainText("Später (ab 11 Tagen)");
  await kunde.goto(formularUrl);
  await expect(form.locator("[name=description]")).toHaveValue("");
  await expect(form.locator("[name=zeit]:checked")).toHaveCount(0);
});
