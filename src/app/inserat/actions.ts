"use server";
import { setAvailability } from "../../availability";
import { currentUser } from "../../auth";
import { ctx } from "../../context";
import { setPricing } from "../../pricing";
import type { User } from "../../requests";
import { back, run } from "../run";

/** Speichern und mit Bestätigung auf der Inseratsseite bleiben. */
async function speichern(info: string, fn: (user: User) => Promise<unknown>) {
  const user = await currentUser();
  if (!user) return back();
  await run(() => fn(user), info, "/inserat");
}

export async function availabilityAction(form: FormData) {
  await speichern("Verfügbarkeit gespeichert", (u) => setAvailability(ctx, u, Object.fromEntries(form)));
}

export async function pricingAction(form: FormData) {
  await speichern("Rabatte & Aufschläge gespeichert", (u) => setPricing(ctx, u, Object.fromEntries(form)));
}
