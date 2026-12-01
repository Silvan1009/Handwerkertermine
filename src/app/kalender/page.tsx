import { redirect } from "next/navigation";
import { openFlash } from "../../accounts";
import { currentUser } from "../../auth";
import { calendarItems, type CalendarItem } from "../../calendar";
import { ctx } from "../../context";
import { countMyTurn } from "../../requests";
import { PARTS, PART_LABELS, type Part } from "../../slots";
import { dayKey, dayRange, formatLocal, formatTime as hm, parseLocal, weekday } from "../../time";
import { Flash, Nav } from "../ui";
import * as a from "./actions";

export const dynamic = "force-dynamic";

const ICONS = { app: "📱", extern: "📒", blocker: "🚫" } as const;
const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

/** Kalendertag (UTC-Mitternacht) – nur zum Rechnen mit Tagen, nicht für Zeitpunkte. */
const utc = (key: string) => new Date(`${key.length === 7 ? `${key}-01` : key}T00:00Z`);
const keyOf = (d: Date) => d.toISOString().slice(0, 10);
const addMonths = (monat: string, n: number) => {
  const d = utc(monat);
  return keyOf(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1))).slice(0, 7);
};
/** Gültiger Schlüssel (Tag bzw. Monat) – sonst null; verhindert z. B. „2030-02-31“. */
const valid = (s: string | undefined, len: 7 | 10) =>
  s && s.length === len && /^\d{4}-\d{2}(-\d{2})?$/.test(s) && !Number.isNaN(utc(s).getTime()) && keyOf(utc(s)).startsWith(s) ? s : null;

const overlaps = (i: CalendarItem, [s, e]: [Date, Date]) => i.start < e && i.end > s;

/** Zeitspanne eines Eintrags aus Sicht des Tages: „08:00–12:00“, „ganzer Tag“ oder mit Datum, wenn er über den Tag hinausreicht. */
function span(i: CalendarItem, [s, e]: [Date, Date]) {
  if (i.start <= s && i.end >= e) return "ganzer Tag";
  const from = i.start < s ? formatLocal(i.start) : hm(i.start);
  const to = i.end > e ? formatLocal(i.end) : i.end.getTime() === e.getTime() ? "24:00" : hm(i.end);
  return `${from}–${to}`;
}

export default async function Kalender({ searchParams }: { searchParams: Promise<{ monat?: string; tag?: string; flash?: string }> }) {
  const user = await currentUser();
  if (!user || user.role !== "handwerker") redirect("/");
  const params = await searchParams;
  const turns = await countMyTurn(ctx, user);
  const f = params.flash ? openFlash(ctx, params.flash) : null; // nur von uns signierte Meldungen anzeigen
  const heute = dayKey(new Date());
  const tag = valid(params.tag, 10) ?? heute;
  const monat = valid(params.monat, 7) ?? tag.slice(0, 7);

  // Monatsraster: Tage des Monats, davor Leerzellen bis Montag
  const first = utc(monat);
  const lead = weekday(`${monat}-01`);
  const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const days = Array.from({ length: count }, (_, i) => `${monat}-${String(i + 1).padStart(2, "0")}`);

  const tagRange = dayRange(tag);
  const monthFrom = dayRange(days[0])[0];
  const monthTo = dayRange(days[count - 1])[1];
  // Ein Abruf für Monat und gewählten Tag (der Tag kann außerhalb des angezeigten Monats liegen)
  const items = await calendarItems(
    ctx, user.id,
    new Date(Math.min(monthFrom.getTime(), tagRange[0].getTime())),
    new Date(Math.max(monthTo.getTime(), tagRange[1].getTime())),
  );
  const perDay = new Map<string, number>(); // Termine (App + extern) zählen am Tag ihres Beginns – wie die Kapazitätsprüfung
  for (const i of items) if (i.kind !== "blocker") perDay.set(dayKey(i.start), (perDay.get(dayKey(i.start)) ?? 0) + 1);
  const max = user.maxPerDay;
  const dayItems = items.filter((i) => overlaps(i, tagRange));

  const monthLabel = first.toLocaleDateString("de-DE", { timeZone: "UTC", month: "long", year: "numeric" });
  const tagLabel = utc(tag).toLocaleDateString("de-DE", { timeZone: "UTC", weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });
  // Blockieren mit einem Tipp; was schon blockiert ist, lässt sich nicht noch einmal antippen
  const blocks: [art: "ganz" | Part, label: string, range: [Date, Date]][] = [
    ...(Object.keys(PARTS) as Part[]).map((p): (typeof blocks)[number] =>
      [p, PART_LABELS[p], [parseLocal(`${tag}T${PARTS[p][0]}`), parseLocal(`${tag}T${PARTS[p][1]}`)]]),
    ["ganz", "Ganzer Tag", tagRange],
  ];
  const isBlocked = ([s, e]: [Date, Date]) => dayItems.some((i) => i.kind === "blocker" && i.start <= s && i.end >= e);
  const hidden = <input type="hidden" name="tag" value={tag} />;

  return (
    <>
      <Nav user={user} path="/kalender" turns={turns} />
      <h2>📅 Kalender</h2>
      <Flash f={f} />

      <div className="split">
      <div>
      <p className="monatswahl">
        <a href={`/kalender?monat=${addMonths(monat, -1)}&tag=${tag}`} aria-label="Vorheriger Monat">‹ zurück</a>
        <b>{monthLabel}</b>
        <a href={`/kalender?monat=${addMonths(monat, 1)}&tag=${tag}`} aria-label="Nächster Monat">vor ›</a>
      </p>
      <div className="monat">
        {WEEKDAYS.map((w) => <b key={w}>{w}</b>)}
        {Array.from({ length: lead }, (_, i) => <span key={`leer${i}`} />)}
        {days.map((d) => {
          const n = perDay.get(d) ?? 0;
          const blocked = items.some((i) => i.kind === "blocker" && overlaps(i, dayRange(d)));
          const full = max != null && n >= max;
          return (
            <a
              key={d}
              href={`/kalender?tag=${d}`}
              data-tag={d}
              className={[full && "voll", d === heute && "heute"].filter(Boolean).join(" ") || undefined}
              aria-current={d === tag ? "date" : undefined}
              aria-label={full ? `${Number(d.slice(8))}., ${n}/${max} Termine, voll${blocked ? ", blockiert" : ""}` : undefined}
            >
              {Number(d.slice(8))}
              <br />
              <small>{max != null ? `${n}/${max}` : n || ""}</small>
              {blocked && "🚫"}
            </a>
          );
        })}
      </div>
      <p><small>Zahl = Termine (App + extern){max != null && <> / <a href="/inserat">max. pro Tag</a></>} · 🚫 = blockiert · <a href="/kalender">Heute</a></small></p>

      </div>

      <div>
      <h3>{tagLabel}</h3>
      {dayItems.length === 0 && <p>Keine Einträge.</p>}
      <ul id="eintraege">
        {dayItems.map((i) => (
          <li key={i.kind === "app" ? `a${i.requestId}` : `e${i.entryId}`}>
            <span>{ICONS[i.kind]} {span(i, tagRange)} {i.title}</span>
            {i.kind !== "app" && (
              <form action={a.deleteEntryAction}>
                {hidden}
                <input type="hidden" name="entryId" value={i.entryId} />
                <button className="danger kompakt">Löschen</button>
              </form>
            )}
          </li>
        ))}
      </ul>

      <form action={a.blockAction} aria-label="Blockieren" className="card">
        <h3>🚫 Mit einem Tipp blockieren</h3>
        {hidden}
        <div className="knoepfe">
          {blocks.map(([art, label, range]) => (
            <button key={art} name="art" value={art} disabled={isBlocked(range)}>{label}</button>
          ))}
        </div>
        <small>In blockierten Zeiten werden keine App-Termine vereinbart. Kunden sehen nur „belegt“.</small>
      </form>

      <details className="card">
        <summary>Termin, Uhrzeit oder Urlaub eintragen</summary>
        <form action={a.entryAction} aria-label="Eintrag">
          {hidden}
          <label className="feld">
            Was?
            <select name="kind" defaultValue="extern">
              <option value="extern">📒 Externer Termin (zählt für „Termine pro Tag“)</option>
              <option value="blocker">🚫 Blocker (Urlaub, ausgebucht …)</option>
            </select>
          </label>
          <div className="felder">
            <label className="feld">von<input type="time" name="von" /></label>
            <label className="feld">bis<input type="time" name="bis" /></label>
          </div>
          <small>Ohne Uhrzeit gilt der ganze Tag.</small>
          <label className="feld">Letzter Tag (optional, z. B. Urlaub oder „ausgebucht bis“)<input type="date" name="bisTag" min={tag} /></label>
          <label className="feld">Titel (optional, nur für dich sichtbar)<input name="title" maxLength={200} /></label>
          <button className="primary">Eintragen</button>
        </form>
      </details>
      </div>
      </div>
    </>
  );
}
