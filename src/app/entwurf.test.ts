import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ladeEntwurf, merkeEntwurf, verwerfeEntwurf } from "./entwurf";

const MAX = 1000;
const MINUTE = 60_000;

function form(felder: Record<string, string | string[]> = {}) {
  const f = new FormData();
  for (const [name, wert] of Object.entries({ craftsmanId: "2", description: "Hahn tropft", ...felder }))
    for (const w of [wert].flat()) f.append(name, w);
  return f;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.runAllTimers(); // leert den gemeinsamen Speicher
  vi.useRealTimers();
});

it("merkt sich Text und Zeiten – nur für diesen Nutzer und diesen Handwerker", () => {
  merkeEntwurf(1, form({ zeit: ["a/b", "c/d"], eigenTag: "2030-01-05", eigenVon: "09:00", eigenDauer: "60" }));
  expect(ladeEntwurf(1, 2)).toEqual({
    craftsmanId: 2, description: "Hahn tropft", notfall: false, zeiten: ["a/b", "c/d"], eigenTag: "2030-01-05", eigenVon: "09:00", eigenDauer: "60",
  });
  expect(ladeEntwurf(1, 3)).toBeUndefined();
  expect(ladeEntwurf(2, 2)).toBeUndefined();
  merkeEntwurf(1, form({ description: "neu ✓ „äöü“", notfall: "on" }));
  expect(ladeEntwurf(1, 2)).toMatchObject({ description: "neu ✓ „äöü“", notfall: true, zeiten: [] });
});

it("Länge und Anzahl aller Felder sind begrenzt", () => {
  const lang = "x".repeat(5000);
  merkeEntwurf(1, form({ description: lang, zeit: Array(40).fill(lang), eigenTag: lang, eigenVon: lang, eigenDauer: lang }));
  const e = ladeEntwurf(1, 2)!;
  expect([e.description, e.eigenTag, e.eigenVon, e.eigenDauer].map((x) => x.length)).toEqual([2000, 10, 5, 5]);
  expect(e.zeiten.map((z) => z.length)).toEqual(Array(30).fill(60));
});

it("gilt 10 Minuten ab dem letzten Merken; ein älterer Entwurf löscht den neueren nicht", () => {
  merkeEntwurf(1, form());
  vi.advanceTimersByTime(9 * MINUTE);
  merkeEntwurf(1, form({ description: "neuer" }));
  vi.advanceTimersByTime(9 * MINUTE);
  expect(ladeEntwurf(1, 2)?.description).toBe("neuer");
  vi.advanceTimersByTime(MINUTE);
  expect(ladeEntwurf(1, 2)).toBeUndefined();
});

it("pro Nutzer höchstens ein Entwurf und ein Timer, nach dem Verwerfen keiner mehr", () => {
  for (let i = 0; i < 100; i++) merkeEntwurf(1, form());
  expect(vi.getTimerCount()).toBe(1);
  verwerfeEntwurf(1);
  verwerfeEntwurf(1);
  expect(vi.getTimerCount()).toBe(0);
  expect(ladeEntwurf(1, 2)).toBeUndefined();
});

it("insgesamt begrenzt: der am längsten unveränderte Entwurf weicht", () => {
  for (let id = 1; id <= MAX; id++) merkeEntwurf(id, form());
  merkeEntwurf(2, form()); // Erneuern braucht keinen Platz: verdrängt niemanden
  expect(vi.getTimerCount()).toBe(MAX);
  expect(ladeEntwurf(1, 2)).toBeDefined();
  merkeEntwurf(1, form()); // 1 und 2 sind gerade erneuert – jetzt ist 3 der älteste
  merkeEntwurf(MAX + 1, form());
  expect(vi.getTimerCount()).toBe(MAX);
  expect([1, 2, 3, 4, MAX + 1].map((id) => !!ladeEntwurf(id, 2))).toEqual([true, true, false, true, true]);
});

it("riesige Felder bleiben nicht im Speicher – weder gemerkt noch nach dem Ersetzen", () => {
  setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc") as () => void;
  const belegt = () => {
    for (let i = 0; i < 3; i++) gc();
    const { heapUsed, external } = process.memoryUsage(); // external: dort liegen die Daten der Buffer
    return (heapUsed + external) / 1e6;
  };
  const gross = (i: number) => `${i}`.padEnd(1000, "x").repeat(10_000); // 10 MB, jedes Mal ein neuer Text
  const vorher = belegt();
  for (let i = 0; i < 8; i++) merkeEntwurf(i % 2, form({ description: gross(i), zeit: gross(i), eigenTag: gross(i), eigenVon: gross(i) }));
  expect(ladeEntwurf(1, 2)!.description).toHaveLength(2000);
  expect(belegt() - vorher).toBeLessThan(5);
});
