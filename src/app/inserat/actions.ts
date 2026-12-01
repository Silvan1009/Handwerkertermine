"use server";
import { setNotfall } from "../../availability";
import { setMaxPerDay } from "../../calendar";
import { ctx } from "../../context";
import { setPricing } from "../../pricing";
import { asUser } from "../run";

export async function availabilityAction(form: FormData) {
  await asUser(async (u) => {
    await setMaxPerDay(ctx, u, { maxPerDay: form.get("maxPerDay") ?? "" }); // zuerst: kann an der Eingabe scheitern
    await setNotfall(ctx, u, form.has("notfall"));
  }, "Verfügbarkeit gespeichert", "/inserat");
}

export async function pricingAction(form: FormData) {
  await asUser((u) => setPricing(ctx, u, Object.fromEntries(form)), "Rabatte & Aufschläge gespeichert", "/inserat");
}
