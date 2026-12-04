import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Portal za majstora',
};

export default function WorkshopPortalLayout({ children }: { children: React.ReactNode }) {
  return children;
}
