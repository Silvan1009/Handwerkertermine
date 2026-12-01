import { addEntry } from "../calendar";
import { ctx } from "../context";
import { addDays, dayKey, dayRange } from "../time";
import { users } from "./schema";

const [, mueller, schmidt] = await ctx.db.insert(users).values([
  { name: "Erika Kundin", email: "erika@example.com", role: "kunde", plz: "80331", ort: "München", phoneHash: "seed-erika", phoneHint: "00" }, // Telefon gilt als verifiziert
  { name: "Müller Sanitär", email: "mueller@example.com", role: "handwerker", trade: "Sanitär", plz: "80335", ort: "München", notfall: true },
  { name: "Schmidt Elektro", email: "schmidt@example.com", role: "handwerker", trade: "Elektriker", plz: "85221", ort: "Dachau" },
  { name: "Weber Malerbetrieb", email: "weber@example.com", role: "handwerker", trade: "Maler", plz: "10115", ort: "Berlin" },
]).returning();

// Kalender relativ zu heute, damit „frei ab“ und belegte Zeiten immer etwas zeigen
const day = (n: number) => addDays(dayKey(new Date()), n);
await addEntry(ctx, mueller, { kind: "extern", start: `${day(1)}T08:00`, end: `${day(1)}T12:00`, title: "Heizungswartung" });
await addEntry(ctx, schmidt, { kind: "blocker", start: dayRange(day(0))[0], end: dayRange(day(5))[1], title: "Urlaub" });
console.log("Seed fertig");
