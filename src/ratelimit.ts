import { UserError } from "./errors";

export type Limit = (key: string, max: number, windowMs: number) => void;

/**
 * Einfaches In-Memory-Limit (gleitendes Fenster). Reicht für eine Instanz; bei mehreren
 * Instanzen durch Redis o. Ä. ersetzen – die Signatur bleibt gleich.
 */
export function createLimiter(now = () => Date.now(), maxKeys = 10_000): Limit {
  // Reihenfolge der Map = zuletzt genutzt am Ende. `until`: Ab dann zählt kein Treffer des Schlüssels mehr.
  const keys = new Map<string, { hits: number[]; until: number }>();
  let swept = -Infinity;
  return (key, max, windowMs) => {
    const t = now();
    const known = keys.get(key);
    const hits = known?.hits.filter((x) => x > t - windowMs) ?? [];
    keys.delete(key);
    if (keys.size >= maxKeys) {
      if (t - swept >= 60_000) {
        swept = t;
        for (const [k, v] of keys) if (v.until <= t) keys.delete(k);
      }
      if (keys.size >= maxKeys) keys.delete(keys.keys().next().value!); // voll: Der am längsten ungenutzte weicht
    }
    const ok = hits.length < max;
    if (ok) hits.push(t);
    keys.set(key, { hits, until: (hits.at(-1) ?? t) + windowMs });
    if (!ok) throw new UserError("Zu viele Versuche – bitte später erneut");
  };
}

export const HOUR = 3600_000;
export const DAY = 24 * HOUR;
