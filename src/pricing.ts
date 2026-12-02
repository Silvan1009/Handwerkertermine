import { eq } from "drizzle-orm";
import { UserError } from "./errors";
import type { Ctx } from "./context";
import { CATEGORIES, users } from "./db/schema";
import { CATEGORY_LABELS } from "./availability";
import type { User } from "./requests";

export const PRICE_KINDS = [...CATEGORIES, "app", "erstkunde"] as const;
export type Kind = (typeof PRICE_KINDS)[number];
const DISCOUNT_ONLY: Kind[] = ["app", "erstkunde"]; // „Rabatt“ darf keine versteckte Gebühr sein

export const KIND_LABELS: Record<Kind, string> = { ...CATEGORY_LABELS, app: "Buchung über die App", erstkunde: "Erstkunde" };

/** value: Prozent bzw. Cent. Positiv = Aufschlag, negativ = Rabatt. */
export type Rule = { mode: "prozent" | "absolut"; value: number };
export type Pricing = Partial<Record<Kind, Rule>>;
export type Condition = { kind: Kind; rule: Rule };

const eur = (cents: number) =>
  (cents / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" }).replace(/\s/g, " ");
export const formatRule = (r: Rule) =>
  `${r.value > 0 ? "+" : ""}${r.mode === "prozent" ? `${r.value.toLocaleString("de-DE")} %` : eur(r.value)}`;
export const formatConditions = (cs: Condition[]) => cs.map((c) => `${KIND_LABELS[c.kind]} ${formatRule(c.rule)}`).join(" · ");

/** Formular → Regeln. Felder: `<kind>_value` (leer = keine Regel), `<kind>_mode`. */
export function parsePricing(input: Record<string, unknown>): Pricing {
  const out: Pricing = {};
  for (const k of PRICE_KINDS) {
    const raw = String(input[`${k}_value`] ?? "").trim();
    const n = Number(raw.replace(",", "."));
    if (!raw || n === 0) continue; // 0 = keine Regel
    const mode = input[`${k}_mode`] === "absolut" ? "absolut" : "prozent";
    if (!Number.isFinite(n)) throw new UserError(`${KIND_LABELS[k]}: keine gültige Zahl`);
    if (DISCOUNT_ONLY.includes(k) && n > 0) throw new UserError(`${KIND_LABELS[k]}: nur Rabatte (negative Werte) erlaubt`);
    const [min, max] = mode === "prozent" ? [-100, 300] : [-5000, 5000];
    if (n < min || n > max) throw new UserError(`${KIND_LABELS[k]}: erlaubt sind ${min} bis +${max} ${mode === "prozent" ? "%" : "€"}`);
    const value = mode === "absolut" ? Math.round(n * 100) : n;
    if (value !== 0) out[k] = { mode, value }; // z. B. 0,001 € ist gerundet nichts
  }
  return out;
}

/** Reine Funktion: welche Regeln gelten für diese Buchung? */
export function conditionsFor(pricing: Pricing, o: { urgency: Kind; firstCustomer: boolean }): Condition[] {
  const kinds: Kind[] = [o.urgency, "app", ...(o.firstCustomer ? (["erstkunde"] as const) : [])];
  return kinds.flatMap((kind) => (pricing[kind] ? [{ kind, rule: pricing[kind] }] : []));
}

export async function setPricing(ctx: Ctx, user: User, input: Record<string, unknown>) {
  if (user.role !== "handwerker") throw new UserError("Nicht erlaubt");
  await ctx.db.update(users).set({ pricing: parsePricing(input) }).where(eq(users.id, user.id));
}
