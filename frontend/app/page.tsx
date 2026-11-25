import { ApexLandingPage } from '@apex/system-public-site/screens/ApexLandingPage';

import { getCompanyBranding } from '@/lib/get-company-branding';

export default async function HomePage() {
  return <ApexLandingPage branding={await getCompanyBranding()} />;
}
