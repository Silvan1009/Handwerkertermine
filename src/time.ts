import { z } from "zod";

/** Alle Termine sind deutsche Ortszeit – unabhängig von der Zeitzone des Servers. */
export const TZ = "Europe/Berlin";

const parts = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

const berlin = (d: Date) => Object.fromEntries(parts.formatToParts(d).map((x) => [x.type, Number(x.value)]));

/** Minuten, die Berlin zum Zeitpunkt d vor UTC liegt (60 bzw. 120). */
function offsetMin(d: Date) {
  const p = berlin(d);
  return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(d.getTime() / 1000) * 1000) / 60_000;
}

/** Wert eines `<input type="datetime-local">` („2030-01-07T08:00“, Berliner Zeit) → Date. Was es nicht gibt (31.02.,
 *  02:30 in der Nacht der Sommerzeit-Umstellung), ist ungültig, statt still verschoben zu werden. */
export function parseLocal(s: string) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d))?$/.exec(s);
  if (!m) return new Date(NaN);
  const want = m.slice(1).map((x) => Number(x ?? 0));
  const [y, mo, d, h, min, sec] = want;
  const asUtc = Date.UTC(y, mo - 1, d, h, min, sec);
  const guess = asUtc - offsetMin(new Date(asUtc)) * 60_000; // zweiter Schritt korrigiert Sommerzeit-Wechsel
  const result = new Date(asUtc - offsetMin(new Date(guess)) * 60_000);
  const p = berlin(result);
  return [p.year, p.month, p.day, p.hour, p.minute, p.second].every((x, i) => x === want[i]) ? result : new Date(NaN);
}

/** Gibt es diesen Kalendertag („YYYY-MM-DD“)? */
export const isDay = (key: string) => !Number.isNaN(parseLocal(`${key}T00:00`).getTime());

// Formularwerte sind Berliner Ortszeit; Date-Objekte (angetippte Zeiten, Tests) werden direkt übernommen.
export const LocalDate = z.preprocess((v) => (typeof v === "string" ? parseLocal(v) : v), z.date("Ungültiges Datum"));

const days = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ }); // einmal angelegt: die Suche rechnet viele Tage aus
/** Berliner Kalendertag eines Zeitpunkts als „YYYY-MM-DD“. */
export const dayKey = (d: Date) => days.format(d);

// Rechnen mit Kalendertagen läuft in UTC – dort hat jeder Tag 24 Stunden.
const utcDay = (key: string) => Date.parse(`${key}T00:00Z`);
export const addDays = (key: string, n: number) => new Date(utcDay(key) + n * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => (utcDay(b) - utcDay(a)) / 86_400_000;
/** 0 = Montag … 6 = Sonntag */
export const weekday = (key: string) => (new Date(utcDay(key)).getUTCDay() + 6) % 7;

/** Beginn und Ende (exklusiv) eines Berliner Kalendertags – berücksichtigt 23-/25-Stunden-Tage. */
export function dayRange(key: string): [Date, Date] {
  return [parseLocal(`${key}T00:00`), parseLocal(`${addDays(key, 1)}T00:00`)];
}

export const formatLocal = (d: Date) =>
  d.toLocaleString("de-DE", { timeZone: TZ, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export const formatTime = (d: Date) => d.toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
export const formatDay = (d: Date) => d.toLocaleDateString("de-DE", { timeZone: TZ, weekday: "short", day: "2-digit", month: "2-digit" });
/** „Mo., 07.01., 08:00 – 10:00“; das Enddatum steht nur da, wenn es ein anderer Tag ist. */
export const formatRange = (start: Date, end: Date) =>
  `${formatLocal(start)} – ${dayKey(start) === dayKey(end) ? formatTime(end) : formatLocal(end)}`;
