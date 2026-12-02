import { notFound } from "next/navigation";
import { devMailbox, devPostfachEnabled } from "../../mail";
import { formatLocal } from "../../time";

export const dynamic = "force-dynamic";

/** Test-Postfach, nur in der Entwicklung: SMS und – ohne SMTP – alle Mails inkl. klickbarer Login-Links. */
export default function Postfach() {
  if (!devPostfachEnabled) notFound();
  return (
    <>
      <h2>📬 Test-Postfach</h2>
      <p><a href="/postfach">Aktualisieren</a> · <a href="/">Zur App</a></p>
      {devMailbox.length === 0 && <p>Noch nichts angekommen.</p>}
      {devMailbox.map((m, i) => (
        <article key={i} className="card mail">
          <small>{formatLocal(m.at)} · an {m.to}</small>
          <br />
          <b>{m.subject}</b>
          <p>
            {m.text.split(/(https?:\/\/\S+)/).map((part, j) => (j % 2 ? <a key={j} href={part}>👉 Link öffnen</a> : part))}
          </p>
        </article>
      ))}
    </>
  );
}
