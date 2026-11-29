import type { Flash as Meldung } from "../accounts";
import type { User } from "../requests";

type Path = "/" | "/kalender" | "/inserat" | "/profil";

const LINKS: Record<User["role"], [href: string, icon: string, label: string][]> = {
  handwerker: [["/", "📋", "Anfragen"], ["/kalender", "📅", "Kalender"], ["/inserat", "🛠️", "Inserat"], ["/profil", "👤", "Profil"]],
  kunde: [["/", "🔍", "Suchen"], ["/#anfragen", "📋", "Meine Anfragen"], ["/profil", "👤", "Profil"]],
};

/** Hauptnavigation. Wird von den Seiten gerendert (nicht vom Layout) – so bleibt nach dem Abmelden nichts Altes stehen. */
export const Nav = ({ user, path }: { user: User; path: Path }) => (
  <nav className="nav" aria-label="Hauptnavigation">
    {LINKS[user.role].map(([href, icon, label]) => (
      <a key={href} href={href} aria-current={href === path ? "page" : undefined}>
        {icon} <span>{label}</span>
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
