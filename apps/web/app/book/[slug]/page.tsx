import type { Metadata } from 'next';
import { ClientOnly } from '@/components/ClientOnly';
import { BookClient } from './BookClient';

// The address is the only key to the page, so search engines stay out.
export const metadata: Metadata = {
  title: 'Book an appointment',
  robots: { index: false, follow: false },
};

export default async function BookPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return (
    <ClientOnly>
      <BookClient slug={slug} />
    </ClientOnly>
  );
}
