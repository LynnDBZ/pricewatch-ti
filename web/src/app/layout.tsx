import type { Metadata } from "next";
import "@fontsource/plus-jakarta-sans/400.css";
import "@fontsource/plus-jakarta-sans/500.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "PriceWatch PE — Comparador de Precios en Perú",
  description:
    "Consultas rápidas de precios, historial y fichas técnicas en tiendas retail del Perú.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es-PE">
      <body className="min-h-screen bg-canvas font-sans text-ink antialiased selection:bg-brand selection:text-white">
        {children}
      </body>
    </html>
  );
}
