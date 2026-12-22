import type { Metadata } from "next";
import { Cormorant_Garamond, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { AdminProvider } from "@/context/AdminContext";
import { StaffAuthProvider } from "@/context/StaffAuthContext";
import { AdminShell } from "@/components/layout/AdminShell";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jakarta",
  display: "swap",
});

const cormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-cormorant",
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
    <html lang="en" className={`${jakarta.variable} ${cormorant.variable}`}>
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

