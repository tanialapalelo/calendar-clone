import type { Metadata } from 'next';
import { BookingPagesClient } from './BookingPagesClient';

export const metadata: Metadata = { title: 'Appointment schedules' };

export default function BookingPagesPage() {
  return <BookingPagesClient />;
}
