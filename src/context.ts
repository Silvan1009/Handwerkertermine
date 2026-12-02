import { createDb, type Db } from "./db";
import { send, sendSms, type Send, type SendSms } from "./mail";
import { createLimiter, type Limit } from "./ratelimit";

/** Alle Abhängigkeiten der Fachlogik. Tests bauen sich ihren eigenen Ctx. */
export type Ctx = { db: Db; send: Send; sms: SendSms; limit: Limit; appUrl: string; secret: string; phoneSecret: string };

const MIN_SECRET = 32;
function secret(name: "AUTH_SECRET" | "PHONE_SECRET", devFallback: string) {
  const value = process.env[name]?.trim() ?? "";
  if (process.env.NODE_ENV !== "production") return value || devFallback;
  if (value.length < MIN_SECRET) throw new Error(`${name} fehlt oder ist zu kurz (mindestens ${MIN_SECRET} Zeichen)`);
  return value;
}

/** In Produktion beim Start prüfen, statt erst bei der ersten Anmeldung zu scheitern. */
export function validateProdEnv() {
  if (process.env.NODE_ENV !== "production") return;
  secret("AUTH_SECRET", "");
  secret("PHONE_SECRET", "");
  if (!process.env.SMTP_URL?.trim()) throw new Error("SMTP_URL fehlt");
}

// In GitHub Codespaces zeigen Links auf die weitergeleitete Adresse statt auf localhost.
const codespaceUrl =
  process.env.CODESPACE_NAME &&
  `https://${process.env.CODESPACE_NAME}-3000.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN ?? "app.github.dev"}`;

export const ctx: Ctx = {
  db: createDb(process.env.DATABASE_URL ?? "file:local.db"),
  send,
  sms: sendSms,
  limit: createLimiter(),
  appUrl: process.env.APP_URL || codespaceUrl || "http://localhost:3000",
  get secret() {
    return secret("AUTH_SECRET", "dev-secret");
  },
  // Eigener Schlüssel: Daran hängen die Bewertungen. AUTH_SECRET lässt sich so wechseln, ohne sie zu verlieren.
  get phoneSecret() {
    return secret("PHONE_SECRET", "dev-phone-secret");
  },
};
