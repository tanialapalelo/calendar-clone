import type { Metadata } from 'next';
import { TrashClient } from './TrashClient';

export const metadata: Metadata = { title: 'Trash' };

export default function TrashPage() {
  return <TrashClient />;
}
