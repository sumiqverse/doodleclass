import type { Metadata } from 'next';
import '../../../desktop/src/renderer/styles.css';
import 'katex/dist/katex.min.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'DoodleClass',
  description: 'Your personal visual AI tutor',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
