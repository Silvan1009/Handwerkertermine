import type { NextConfig } from "next";

// GitHub Codespaces (Test am Handy): App läuft hinter https://<name>-3000.app.github.dev
const codespaces = "*.app.github.dev";

export default {
  // Der Antwort-Link steht in der Adresse – nie als Referrer an andere Seiten weitergeben. Nicht „no-referrer“: Damit senden
  // Browser bei Formularen ohne JavaScript „Origin: null“, und Next lehnt die Server Action ab (CSRF-Schutz).
  headers: async () => [{ source: "/antwort/:token", headers: [{ key: "Referrer-Policy", value: "same-origin" }] }],
  allowedDevOrigins: [codespaces],
  // bodySizeLimit: bis zu 5 Fotos à 10 MB (der Browser verkleinert sie normalerweise vorher auf ~300 KB)
  experimental: { serverActions: { allowedOrigins: [codespaces], bodySizeLimit: "55mb" } },
} satisfies NextConfig;
