import { expect, it } from "vitest";
import type { Rating } from "./db/schema";
import { parseLocal as t } from "./time";
import { scoreOf, summaryOf, urgencyOf } from "./urgency";

const n = (r: Rating, k: number): Rating[] => Array(k).fill(r);

it.each<[string, Rating[], number, boolean]>([
  ["Neukunde", [], 3, false],
  ["ein 👎 wird verziehen", ["schlecht"], 1, false],
  ["zwei 👎 sperren", n("schlecht", 2), -1, true],
  ["ein ❌ sperrt", ["katastrophe"], -2, true],
  ["❌ nach zwei 👍 wieder frei", ["gut", "gut", "katastrophe"], 0, false],
  ["gute Historie fängt ein ❌ ab", ["katastrophe", ...n("gut", 5)], 3, false],
  ["nur die letzten 10 zählen", [...n("gut", 10), "katastrophe"], 13, false],
  ["Dauer-Übertreiber", ["gut", "schlecht", "gut", "schlecht", "gut", "schlecht", "gut", "schlecht"], -1, true],
])("%s", (_, ratings, score, locked) => {
  expect(scoreOf(ratings)).toEqual({ score, locked });
});

it.each<[string, string[], string]>([
  ["morgen", ["2030-01-08T12:00"], "kurzfristig"],
  ["Tag 3", ["2030-01-10T18:00"], "kurzfristig"],
  ["Tag 4", ["2030-01-11T12:00"], "normal"],
  ["Tag 10", ["2030-01-17T18:00"], "normal"],
  ["Tag 11", ["2030-01-18T12:00"], "spaet"],
  ["die späteste Zeit zählt, egal in welcher Reihenfolge", ["2030-01-18T12:00", "2030-01-08T12:00"], "spaet"],
  ["Ende um Mitternacht zählt zum Vortag", ["2030-01-11T00:00"], "kurzfristig"],
])("urgencyOf: %s", (_, ends, expected) => {
  const now = t("2030-01-07T23:30"); // es zählt der Berliner Kalendertag, nicht je 24 Stunden
  expect(urgencyOf(ends.map((end) => ({ end: t(end) })), now)).toBe(expected);
});

it("urgencyOf: zählt über die Sommerzeit hinweg richtig", () => {
  const now = t("2030-03-29T00:30");
  expect(urgencyOf([{ end: t("2030-04-01T12:00") }], now)).toBe("kurzfristig"); // Tag 3
  expect(urgencyOf([{ end: t("2030-04-02T12:00") }], now)).toBe("normal");
});

it("summaryOf: verständliche Bilanz", () => {
  expect(summaryOf([])).toBe("Noch keine Bewertungen");
  expect(summaryOf(["gut", "unterschaetzt", "schlecht", "gut", "katastrophe"])).toBe("3 von 5 ohne Übertreibung");
});
