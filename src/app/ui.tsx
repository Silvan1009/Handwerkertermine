import type { Flash as Meldung } from "../accounts";
import { RATINGS } from "../db/schema";
import { devPostfachEnabled } from "../mail";
import type { User } from "../requests";
import { formatDay } from "../time";
import { PART_LABELS, type Half } from "../slots";
import { RATING_LABELS, summaryOf, type Standing } from "../urgency";
import { loginAction } from "./actions";

type Path = "/" | "/suche" | "/kalender" | "/inserat" | "/profil";

const LINKS: Record<User["role"], [href: Path, icon: string, label: string][]> = {
  handwerker: [["/", "📋", "Anfragen"], ["/kalender", "📅", "Kalender"], ["/inserat", "🛠️", "Inserat"], ["/profil", "👤", "Profil"]],
  kunde: [["/", "📋", "Anfragen"], ["/suche", "🔍", "Suchen"], ["/profil", "👤", "Profil"]],
};

/**
 * Hauptnavigation; `turns` (countMyTurn) steht bei „Anfragen“. Wird von den Seiten gerendert (nicht vom Layout) – so bleibt
 * nach dem Abmelden nichts Altes stehen. Bewusst synchron: Lädt sie selbst Daten, bricht ein schneller Klick den Seitenaufbau
 * messbar öfter ab („Connection closed.“ in der Browser-Konsole).
 */
export const Nav = ({ user, path, turns }: { user: User; path?: Path; turns: number }) => (
  <nav className="nav" aria-label="Hauptnavigation">
    {LINKS[user.role].map(([href, icon, label]) => (
      <a key={href} href={href} aria-current={href === path ? "page" : undefined}>
        {icon} <span>{label}{href === "/" && turns > 0 && ` (${turns})`}</span>
      </a>
    ))}
  </nav>
);

/** Statusmeldung nach einer Aktion; `ok` ist das Zeichen für alles, was kein Fehler ist. */
export const Flash = ({ f, ok = "✅" }: { f: Meldung | null; ok?: string }) =>
  f && (
    <p className={`flash ${f.kind}`} role={f.kind === "error" ? "alert" : "status"}>
      {f.kind === "error" ? "❌" : ok} {f.text}
    </p>
  );

export const DevMailboxLink = () =>
  devPostfachEnabled && <p><a href="/postfach">📬 Test-Postfach öffnen</a> (Login-Links & Benachrichtigungen)</p>;

/** Ein Feld für Anmelden und Registrieren. */
export const LoginForm = () => (
  <form action={loginAction} className="card schmal">
    <h2>Anmelden oder registrieren</h2>
    <label className="feld">E-Mail<input name="email" type="email" autoComplete="email" required /></label>
    <button className="primary">Weiter</button>
    <p><small>Du bekommst einen Link per Mail – ganz ohne Passwort.</small></p>
  </form>
);

/** Blättern – nur sichtbar, wenn es mehr als eine Seite gibt. */
export const Pager = ({ page, more, href }: { page: number; more: boolean; href: (page: number) => string }) =>
  (page > 1 || more) && (
    <p className="pager">
      {page > 1 && <a href={href(page - 1)}>‹ Zurück</a>} <span>Seite {page}</span> {more && <a href={href(page + 1)}>Weiter ›</a>}
    </p>
  );
export const pageNo = (s?: string) => Math.min(Math.max(1, parseInt(s ?? "") || 1), 10_000);

/** „frei ab Di., 02.12., vormittags“ */
export const freeFrom = (next: Half | null) =>
  next ? `frei ab ${formatDay(next.start)}, ${PART_LABELS[next.part].toLowerCase()}s` : "in den nächsten 3 Wochen ausgebucht";

/** Bewertungsbilanz eines Kunden: ein Satz (eine Sperre steht immer dabei), Einzelheiten aufklappbar. */
export const Bilanz = ({ standing, titel }: { standing: Standing; titel: string }) => {
  const { ratings, score, locked } = standing;
  const text = `${titel}: ${summaryOf(ratings)}${locked ? " · ⛔ dringende Anfragen gesperrt" : ""}`;
  if (!ratings.length) return <p><small>{text}</small></p>;
  return (
    <details className="bilanz">
      <summary>{text}</summary>
      <p><small>{RATINGS.map((r) => `${RATING_LABELS[r]}: ${ratings.filter((x) => x === r).length}`).join(" · ")} · Punktestand {score}</small></p>
    </details>
  );
};
