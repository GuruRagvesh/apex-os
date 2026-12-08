'use client';
// Analytics -> Work and Productivity -> Productivity. Built in its own PR; until then the server's scope only.
import { BeingBuilt } from '@/components/work-analytics/work-shell';

export default function ProductivityPage() {
  return <BeingBuilt tab="productivity" view="coverage" />;
}
