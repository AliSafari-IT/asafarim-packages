import type { ReactNode } from "react";

import "@asafarim/access-control/styles.css";
import "@asafarim/app-auth/styles.css";
import "@asafarim/app-dock/styles.css";
import "./globals.css";

export const metadata = { title: "Example Reports" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
