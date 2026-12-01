import type { NextRequest } from "next/server";
import { currentUser } from "../../../auth";
import { ctx } from "../../../context";
import { loadImage, openAnswer } from "../../../requests";

/** Foto für Beteiligte: mit Anmeldung oder mit `?key=` (Antwort-Link, nur Fotos dieser einen Anfrage). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const key = req.nextUrl.searchParams.get("key");
  const access = key === null ? null : await openAnswer(ctx, key);
  const user = key === null ? await currentUser() : access?.user; // ist ein Link dabei, zählt nur er
  if (!user) return new Response("Nicht angemeldet", { status: 401 });
  const img = await loadImage(ctx, user, Number((await params).id), access?.requestId).catch(() => null);
  if (!img) return new Response("Nicht gefunden", { status: 404 });
  return new Response(new Uint8Array(img.data), {
    headers: {
      "Content-Type": img.mime,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": key === null ? "private, max-age=31536000, immutable" : "private, no-store", // der Link läuft ab
    },
  });
}
