"use server";
import { currentUser } from "../../auth";
import { addEntry, deleteEntry, entrySpan } from "../../calendar";
import { ctx } from "../../context";
import { UserError } from "../../errors";
import type { User } from "../../requests";
import { PARTS, type Part } from "../../slots";
import { dayKey } from "../../time";
import { back, run } from "../run";

/** Gewählter Tag aus dem Formular (YYYY-MM-DD), sonst heute – landet auch im Rücksprung-Pfad. */
const tagOf = (form: FormData) => {
  const t = String(form.get("tag") ?? "");
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : dayKey(new Date());
};
const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** Wie asUser, aber mit Erfolgsmeldung und Rücksprung auf den gewählten Tag. */
async function kal(form: FormData, info: string, fn: (u: User, tag: string) => Promise<unknown>) {
  const user = await currentUser();
  if (!user) return back();
  const tag = tagOf(form);
  await run(() => fn(user, tag), info, `/kalender?tag=${tag}`);
}

/** Ein Tipp blockiert den gewählten Tag: ganz, vormittags oder nachmittags. */
export async function blockAction(form: FormData) {
  await kal(form, "Blocker eingetragen", (u, day) => {
    const art = field(form, "art");
    if (art !== "ganz" && !Object.hasOwn(PARTS, art)) throw new UserError("Ungültige Eingabe");
    const [from, to] = art === "ganz" ? ["", ""] : PARTS[art as Part];
    return addEntry(ctx, u, { kind: "blocker", ...entrySpan({ day, from, to }) });
  });
}

/** Externer Termin oder Blocker mit Uhrzeit, über mehrere Tage oder beides. */
export async function entryAction(form: FormData) {
  const kind = field(form, "kind");
  await kal(form, kind === "extern" ? "Externer Termin eingetragen" : "Blocker eingetragen", (u, day) =>
    addEntry(ctx, u, {
      kind,
      title: field(form, "title"),
      ...entrySpan({ day, lastDay: field(form, "bisTag"), from: field(form, "von"), to: field(form, "bis") }),
    }),
  );
}

export async function deleteEntryAction(form: FormData) {
  await kal(form, "Eintrag gelöscht", (u) => deleteEntry(ctx, u, Number(form.get("entryId"))));
}
