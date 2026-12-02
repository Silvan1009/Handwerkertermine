"use client";
import { useEffect, useRef, useState } from "react";

const MAX_FILES = 5;

/** Fotoauswahl (Kamera oder Galerie). Verkleinert Bilder vor dem Upload auf max. 1600 px – spart mobile Daten. */
export function ImagePicker() {
  const ref = useRef<HTMLInputElement>(null);
  const run = useRef(0);
  const [status, setStatus] = useState("");

  async function shrinkAll(input: HTMLInputElement) {
    const id = ++run.current;
    const picked = Array.from(input.files ?? []);
    if (!picked.length) return setStatus("");
    setStatus("Fotos werden verkleinert …");
    const dt = new DataTransfer();
    for (const f of picked.slice(0, MAX_FILES)) {
      const small = await shrink(f);
      if (run.current !== id) return; // inzwischen neu ausgewählt
      dt.items.add(small);
    }
    input.files = dt.files;
    setStatus(picked.length > MAX_FILES ? `Nur die ersten ${MAX_FILES} Fotos wurden übernommen.` : "");
  }

  // Schon ausgewählt, bevor React geladen war (langsames Netz)? Dann gab es kein onChange – hier nachholen.
  useEffect(() => void (ref.current?.files?.length && shrinkAll(ref.current)), []);
  return (
    <>
      <input ref={ref} type="file" name="images" accept="image/*" multiple onChange={(e) => shrinkAll(e.currentTarget)} />
      <small aria-live="polite">{status}</small>
    </>
  );
}

async function shrink(file: File, max = 1600): Promise<File> {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file; // unbekanntes Format: Server entscheidet
  try {
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * scale)), Math.max(1, Math.round(bmp.height * scale)));
    const draw = canvas.getContext("2d")!;
    draw.fillStyle = "#fff"; // JPEG kennt keine Durchsichtigkeit – sonst würde sie schwarz
    draw.fillRect(0, 0, canvas.width, canvas.height);
    draw.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.8 });
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file; // klappt das Verkleinern nicht, geht das Original
  } finally {
    bmp.close();
  }
}
