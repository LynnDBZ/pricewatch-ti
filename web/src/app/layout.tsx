import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PriceWatch TI — Comparador Inteligente de Precios",
  description:
    "Búsqueda en vivo paralela, coincidencia inteligente de especificaciones e historial de precios en tiendas de tecnología.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body className="min-h-screen antialiased selection:bg-indigo-100 selection:text-indigo-900">
        {children}
      </body>
    </html>
  );
}
