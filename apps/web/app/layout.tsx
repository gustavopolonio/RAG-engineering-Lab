import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ToastProvider } from "./ui/toast";
import "./globals.css";

export const metadata: Metadata = {
  title: "RAG Engineering Lab",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
