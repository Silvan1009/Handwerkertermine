// Geht beim Absenden einer Anfrage etwas schief, bleiben Text und Zeiten erhalten. Nur im Speicher (eine Server-Instanz, wie
// das Ratelimit), je Nutzer der letzte Entwurf und höchstens 10 Minuten. Fotos gehören nicht dazu.
export type Entwurf = {
  craftsmanId: number; description: string; notfall: boolean; zeiten: string[]; eigenTag: string; eigenVon: string; eigenDauer: string;
};

const TTL = 10 * 60_000;
// Obergrenze für den Speicher: höchstens so viele Entwürfe, jeder wenige KB groß. Wird es voll, weicht der älteste.
const MAX = 1000;
type Eintrag = { daten: Buffer; timer: NodeJS.Timeout };
const g = globalThis as { entwuerfe?: Map<number, Eintrag> }; // globalThis: Seiten und Server Actions teilen ihn sich
const entwuerfe = (g.entwuerfe ??= new Map());

export function merkeEntwurf(userId: number, form: FormData) {
  const text = (name: string, max: number) => String(form.get(name) ?? "").slice(0, max);
  const entwurf: Entwurf = {
    craftsmanId: Number(form.get("craftsmanId")), description: text("description", 2000), notfall: form.has("notfall"),
    zeiten: form.getAll("zeit").slice(0, 30).map((z) => String(z).slice(0, 60)),
    eigenTag: text("eigenTag", 10), eigenVon: text("eigenVon", 5), eigenDauer: text("eigenDauer", 5),
  };
  // Als Bytes kopieren: Ein gekürzter Text kann sonst den ganzen (bis zu 55 MB großen) Ausgangstext im Speicher halten
  const daten = Buffer.from(JSON.stringify(entwurf));
  verwerfeEntwurf(userId); // beendet auch den alten Timer und rückt den Nutzer ans Ende (= neuester)
  if (entwuerfe.size >= MAX) verwerfeEntwurf(entwuerfe.keys().next().value!);
  entwuerfe.set(userId, { daten, timer: setTimeout(verwerfeEntwurf, TTL, userId).unref() }); // der Timer kennt nur die ID
}

/** Entwurf für eine Anfrage an genau diesen Handwerker. */
export function ladeEntwurf(userId: number, craftsmanId: number): Entwurf | undefined {
  const eintrag = entwuerfe.get(userId);
  const entwurf: Entwurf | undefined = eintrag && JSON.parse(eintrag.daten.toString());
  return entwurf?.craftsmanId === craftsmanId ? entwurf : undefined;
}

export function verwerfeEntwurf(userId: number) {
  clearTimeout(entwuerfe.get(userId)?.timer);
  entwuerfe.delete(userId);
}
