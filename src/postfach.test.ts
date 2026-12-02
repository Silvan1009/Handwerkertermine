import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

/** Seite und Mailversand frisch laden: Beide lesen die Umgebung beim Import. */
async function laden(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return { mail: await import("./mail"), Postfach: (await import("./app/postfach/page")).default };
}

it("Entwicklung mit SMTP: Die SMS-Codes stehen weiter im Test-Postfach", async () => {
  const { mail, Postfach } = await laden({ NODE_ENV: "development", SMTP_URL: "smtp://127.0.0.1:1" });
  expect([mail.devMailboxEnabled, mail.devPostfachEnabled]).toEqual([false, true]);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  await mail.sendSms("+4915100000000", "Code 123456");
  log.mockRestore();
  expect(mail.devMailbox[0]).toMatchObject({ to: "+4915100000000", text: "Code 123456" });
  expect(() => Postfach()).not.toThrow(); // vorher: 404, obwohl die App dorthin verlinkt
});

it("Produktion: kein Test-Postfach, keine SMS", async () => {
  const { mail, Postfach } = await laden({ NODE_ENV: "production", SMTP_URL: "" });
  expect(() => Postfach()).toThrow();
  await expect(mail.sendSms("+4915100000000", "x")).rejects.toThrow("nicht konfiguriert");
});
