// DEV ONLY: a Work and Productivity or Team tab fed with its HTML design's
// sample data, for the pixel-diff. Not served in production builds.
import { notFound } from 'next/navigation';
import { FixturePage } from '@/components/work-analytics/fixtures';
import { FIXTURE_KEYS, type FixtureKey } from '@/components/work-analytics/fixture-keys';

export default async function WpFixture({ params }: { params: Promise<{ tab: string }> }) {
  if (process.env.NODE_ENV === 'production') notFound();
  const { tab } = await params;
  if (!(FIXTURE_KEYS as readonly string[]).includes(tab)) notFound();
  return <FixturePage tab={tab as FixtureKey} />;
}
