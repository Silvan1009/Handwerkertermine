import "./globals.css";

export const metadata = { title: "Handwerkertermine" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de">
      <body>
        <header>
          <h1><a href="/">Handwerkertermine</a></h1>
        </header>
        <main>{children}</main>
        <footer>
          <a href="/datenschutz">Datenschutz</a>
        </footer>
      </body>
    </html>
  );
}
