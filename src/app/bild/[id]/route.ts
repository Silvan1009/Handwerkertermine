import type { NextRequest } from "next/server";
import { currentUser } from "../../../auth";
import { ctx } from "../../../context";
import { UserError } from "../../../errors";
import { loadImage, openAnswer } from "../../../requests";

/** Foto für Beteiligte: mit Anmeldung oder mit `?key=` (Antwort-Link, nur Fotos dieser einen Anfrage). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const key = req.nextUrl.searchParams.get("key");
  const access = key === null ? null : await openAnswer(ctx, key);
  const user = key === null ? await currentUser() : access?.user; // ist ein Link dabei, zählt nur er
  if (!user) return new Response("Nicht angemeldet", { status: 401 });
  let img: Awaited<ReturnType<typeof loadImage>>;
  try {
    img = await loadImage(ctx, user, Number((await params).id), access?.requestId);
  } catch (e) {
    if (e instanceof UserError) return new Response("Nicht gefunden", { status: 404 });
    throw e; // Störung: nicht als „gibt es nicht“ ausgeben
  }
  return new Response(new Uint8Array(img.data), {
    headers: {
      "Content-Type": img.mime,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      // Der Browser fragt jedes Mal nach (Konto gelöscht, abgemeldet); mit Link wird nichts gespeichert
      "Cache-Control": key === null ? "private, no-cache" : "private, no-store",
    },
  });
}
