// DEV ONLY: the Assets tab in the design's frame, to compare the page with
// the owner's hr-assets.html design. Not served in production builds.
import { notFound } from 'next/navigation';
import { AssetsFixturePage } from './assets-fixture-page';

export default function HrAssetsFixture() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <AssetsFixturePage />;
}
