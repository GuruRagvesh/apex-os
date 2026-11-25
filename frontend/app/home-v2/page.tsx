import { getCompanyBranding } from '@/lib/get-company-branding';
import { ApexLandingPage } from '@apex/system-public-site/screens/ApexLandingPage';

// Kept as a review/alias route now that this content is promoted to /.
// Renders the exact same shared component, with the preview banner enabled.
export default async function HomeV2Page() {
  return <ApexLandingPage showPreviewBanner branding={await getCompanyBranding()} />;
}
