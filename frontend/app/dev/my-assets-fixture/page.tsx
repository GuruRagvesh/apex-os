// DEV ONLY: My assets fed with the design's sample data, to compare the page with
// docs/design/hr-management/my-assets-employee.html. Not served in production builds.
import { notFound } from 'next/navigation';
import { MyAssetsFixturePage } from './my-assets-fixture-page';

export default function MyAssetsFixture() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <MyAssetsFixturePage />;
}
