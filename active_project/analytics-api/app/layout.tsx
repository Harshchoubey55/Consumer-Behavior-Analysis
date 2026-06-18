import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Consumer Behavior Analytics API',
  description: 'Analytics API for the Consumer Behavior Analysis platform',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: 'system-ui, -apple-system, sans-serif' }}>
        {children}
      </body>
    </html>
  );
}
