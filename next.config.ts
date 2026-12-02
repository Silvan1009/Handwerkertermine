import type { NextConfig } from "next";

// GitHub Codespaces (Test am Handy): App läuft hinter https://<name>-3000.app.github.dev – erlaubt ist nur der eigene
const { CODESPACE_NAME: name, GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: domain = "app.github.dev" } = process.env;
const codespaces = name ? [`${name}-3000.${domain}`] : [];

const dev = process.env.NODE_ENV !== "production";
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "form-action 'self'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Login- und Antwort-Links stehen in der Adresse – nie als Referrer an andere Seiten weitergeben. Nicht „no-referrer“:
  // Damit senden Browser bei Formularen ohne JavaScript „Origin: null“, und Next lehnt die Server Action ab (CSRF-Schutz).
  { key: "Referrer-Policy", value: "same-origin" },
  ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

export default {
  // Fotos setzen ihre eigenen, strengeren Header; das Dev-Manifest von Next verträgt „nosniff“ nicht
  headers: async () => [{ source: "/((?!bild/|_next/static/development/).*)", headers: securityHeaders }],
  allowedDevOrigins: codespaces,
  // bodySizeLimit: bis zu 5 Fotos à 10 MB (der Browser verkleinert sie normalerweise vorher auf ~300 KB)
  experimental: { serverActions: { allowedOrigins: codespaces, bodySizeLimit: "55mb" } },
} satisfies NextConfig;
