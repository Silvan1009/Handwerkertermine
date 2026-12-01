import { redirect } from "next/navigation";
import { sealFlash, type Flash } from "../accounts";
import { currentUser } from "../auth";
import { ctx } from "../context";
import { UserError, userMessage } from "../errors";
import { openAnswer, type User } from "../requests";

// Gemeinsame Helfer für Server Actions.

/** Zurück zu `path` (Standard "/"), optional mit signierter Statusmeldung. */
export function back(f?: Flash, path = "/"): never {
  const sep = path.includes("?") ? "&" : "?";
  redirect(f ? `${path}${sep}flash=${sealFlash(ctx, f)}` : path);
}

/** Führt eine Aktion aus und zeigt Erfolg/Fehler über eine signierte Meldung an – kein Client-State nötig. */
export async function run(fn: () => Promise<unknown>, info?: string, path = "/", errorPath = path) {
  try {
    await fn();
  } catch (e) {
    return back({ kind: "error", text: userMessage(e) }, errorPath);
  }
  back(info ? { kind: "info", text: info } : undefined, path);
}

export async function asUser(fn: (user: User) => Promise<unknown>, info?: string, path?: string) {
  const user = await currentUser();
  if (!user) return back();
  await run(() => fn(user), info, path);
}

/**
 * NUR für Terminaktionen (annehmen, zusagen, vorschlagen, ablehnen): mit Sitzung oder mit Antwort-Link (Feld `key`).
 * Ist ein Link dabei, zählt ausschließlich er – nie eine andere Sitzung – und er gilt nur für seine eigene Anfrage.
 */
export async function asParticipant(form: FormData, fn: (user: User, requestId: number) => Promise<unknown>) {
  const requestId = Number(form.get("requestId"));
  if (!form.has("key")) return asUser((u) => fn(u, requestId));
  const key = String(form.get("key"));
  await run(async () => {
    const access = await openAnswer(ctx, key);
    if (!access || access.requestId !== requestId) throw new UserError("Dieser Link ist ungültig oder abgelaufen");
    await fn(access.user, requestId);
  }, undefined, `/antwort/${encodeURIComponent(key)}`);
}
