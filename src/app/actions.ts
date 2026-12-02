"use server";
import { endAllSessions, register, sendLink } from "../accounts";
import { currentUser, endSession, startSession } from "../auth";
import { ctx } from "../context";
import { UserError, userMessage } from "../errors";
import {
  appealRating, cancelRequest, chooseOption, createRequest, decideAppeal, pickTime, proposeOptions, rateUrgency, rejectOptions,
} from "../requests";
import { dayKey, parseLocal } from "../time";
import { merkeEntwurf, verwerfeEntwurf } from "./entwurf";
import { asParticipant, asUser, back, run } from "./run";

export async function loginAction(form: FormData) {
  await run(() => sendLink(ctx, form.get("email")), "Der Link ist unterwegs – schau in dein Postfach.");
}

export async function registerAction(form: FormData) {
  const token = encodeURIComponent(String(form.get("token")));
  await run(async () => startSession(await register(ctx, Object.fromEntries(form))), undefined, "/", `/willkommen?token=${token}`);
}

export async function logoutAction() {
  try {
    const user = await currentUser();
    if (user) await endAllSessions(ctx, user.id);
  } finally {
    await endSession(); // das Cookie geht auch dann, wenn die Datenbank gerade klemmt
  }
  back();
}

/** Angetippte Zeiten („Beginn/Ende“ als ISO-Zeitpunkte). Geprüft wird in der Fachlogik. */
const tapped = (form: FormData) =>
  form.getAll("zeit").map((v) => {
    const [start, end] = String(v).split("/").map((s) => new Date(s));
    return { start, end };
  });

/** Eigene Zeit einer neuen Anfrage aus den Auswahlfeldern – ohne Tag keine. */
function ownTime(form: FormData) {
  const day = String(form.get("eigenTag") ?? "");
  if (!day) return [];
  const start = parseLocal(`${day}T${form.get("eigenVon")}`);
  return [{ start, end: new Date(start.getTime() + Number(form.get("eigenDauer")) * 60_000) }];
}

export async function createRequestAction(form: FormData) {
  const user = await currentUser();
  if (!user) return back();
  const photos = form.getAll("images").filter((f) => f instanceof File && f.size > 0); // leeres Dateifeld ignorieren
  const { craftsmanId, description } = Object.fromEntries(form);
  const notfall = form.has("notfall");
  const now = new Date();
  try {
    // Über Mitternacht kann aus „normal“ „kurzfristig“ werden – nie etwas anderes absenden, als angezeigt wurde
    if (!notfall && form.get("heute") !== dayKey(now)) throw new UserError("Inzwischen hat ein neuer Tag begonnen – bitte prüfe deine Zeiten noch einmal.");
    const zeiten = notfall ? [] : [...tapped(form), ...ownTime(form)];
    await createRequest(ctx, user, { craftsmanId, description, notfall, zeiten }, photos, now);
  } catch (e) {
    // Nur Kunden, und nur wenn das Konto noch besteht (es kann inzwischen gelöscht sein – dann bleibt nichts zurück)
    if ((await currentUser())?.role === "kunde") merkeEntwurf(user.id, form);
    const text = userMessage(e) + (photos.length ? " Bitte wähle die Fotos neu aus." : "");
    return back({ kind: "error", text }, `/anfrage?an=${Number(craftsmanId)}`);
  }
  verwerfeEntwurf(user.id);
  back({ kind: "info", text: "Anfrage gesendet" });
}

/** Mehrere angetippte Zeiten oder eine eigene. Kunden tippen Zeitfenster an, Handwerker feste Termine. */
export async function proposeAction(form: FormData) {
  await asParticipant(form, (u, requestId) => {
    if (form.has("start")) // eigene Zeit aus den Datumsfeldern (Berliner Ortszeit)
      return proposeOptions(ctx, u, { requestId, zeiten: [{ kind: form.get("kind"), start: form.get("start"), end: form.get("end") }] });
    const kind = u.role === "kunde" ? "zeitfenster" : "termin";
    return proposeOptions(ctx, u, { requestId, zeiten: tapped(form).map((z) => ({ ...z, kind })) });
  });
}

/** Ein Tipp auf eine Uhrzeit („Beginn/Minuten“) – der Termin steht. */
export async function pickAction(form: FormData) {
  const [start, minutes] = String(form.get("uhrzeit")).split("/");
  await asParticipant(form, (u, requestId) => pickTime(ctx, u, { requestId, start: new Date(start), minutes }));
}

export async function chooseAction(form: FormData) {
  await asParticipant(form, (u, requestId) => chooseOption(ctx, u, requestId, Number(form.get("optionId"))));
}

export async function rejectAction(form: FormData) {
  await asParticipant(form, (u, requestId) => rejectOptions(ctx, u, requestId));
}

// Ab hier nur mit Anmeldung – ein Antwort-Link reicht nicht.

export async function rateAction(form: FormData) {
  await asUser((u) => rateUrgency(ctx, u, Number(form.get("requestId")), form.get("rating")));
}

export async function cancelAction(form: FormData) {
  await asUser((u) => cancelRequest(ctx, u, Number(form.get("requestId"))));
}

export async function appealAction(form: FormData) {
  await asUser((u) => appealRating(ctx, u, Number(form.get("requestId")), form.get("reason")));
}

export async function decideAppealAction(form: FormData) {
  await asUser((u) => decideAppeal(ctx, u, Number(form.get("requestId")), form.get("decision")));
}
