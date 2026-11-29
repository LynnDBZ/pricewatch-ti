import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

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
    <html lang="es" className={`${inter.variable} ${mono.variable}`}>
      <body className="min-h-screen bg-[#f7f8fa] font-sans text-gray-900 antialiased selection:bg-teal-700 selection:text-white">
        {children}
      </body>
    </html>
  );
}
