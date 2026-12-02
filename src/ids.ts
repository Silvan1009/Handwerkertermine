import { UserError } from "./errors";

/** IDs kommen aus Formularen und Adressen: Alles außer einer positiven ganzen Zahl ist ein normaler Fachfehler. */
export function validId(id: number) {
  if (!Number.isSafeInteger(id) || id <= 0) throw new UserError("Nicht erlaubt");
}
