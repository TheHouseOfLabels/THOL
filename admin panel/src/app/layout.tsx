import type { Metadata } from "next";
import { Inter, Roboto } from "next/font/google";
import "./globals.css";
import { AdminProvider } from "@/context/AdminContext";
import { StaffAuthProvider } from "@/context/StaffAuthContext";
import { AdminShell } from "@/components/layout/AdminShell";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

const roboto = Roboto({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-roboto",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "The House Of Labels | Commerce Backoffice",
    template: "%s | THOL Backoffice",
  },
  description:
    "Internal enterprise e-commerce backoffice for The House Of Labels — catalog, inventory, orders, fulfilment, CRM, CMS, and analytics.",
  icons: {
    icon: "/brand/favicon.webp",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${roboto.variable}`}>
      <body className="bg-canvas text-ink antialiased">
        <AdminProvider>
          <StaffAuthProvider>
            <AdminShell>{children}</AdminShell>
          </StaffAuthProvider>
        </AdminProvider>
      </body>
    </html>
  );
}

