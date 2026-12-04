// DEV ONLY: the People tab fed with the design's sample data, to compare the page
// with docs/design/hr-management/hr-people.html. Not served in production builds.
import { notFound } from 'next/navigation';
import { PeopleFixturePage } from './people-fixture-page';

export default function HrPeopleFixture() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <PeopleFixturePage />;
}
