import type { ReactNode } from "react";

import "@asafarim/app-auth/styles.css";
import "./globals.css";

export const metadata = { title: "Example App" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
