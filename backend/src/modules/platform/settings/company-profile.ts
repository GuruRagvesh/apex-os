import type { PrismaService } from '../../../prisma/prisma.service';
import { DEFAULT_PUBLIC_COMPANY_BRANDING } from '../../../shared/config/public-company-branding';

export const DEFAULT_COMPANY_PROFILE = {
  ...DEFAULT_PUBLIC_COMPANY_BRANDING,
  contactEmail: 'hr@technoedgels.com',
  website: 'https://www.technoedgels.com/',
  country: 'India',
  timezone: 'Asia/Kolkata',
  currency: 'INR',
  registeredOffice: 'Office No. B-2/201,\nUmang Premiere,\nG.No.677, 687(P), 6 Tal-Haveli,\nDist-Pune, Wagholi-412207,\nMaharashtra, India',
  headOffice: 'Baner Biz Bay,\nOffice No. B-704, B-705 & B-706,\n7th Floor, Laxman Nagar,\nBaner, Pune - 411045,\nMaharashtra, India',
  workingDays: 'Mon-Sat',
  emailSenderName: '',
};

export function escapeCompanyText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function resolveLogoUrl(value: string): string {
  if (/^\/(?![\/\\])/.test(value)) return value;
  // Old profile edits accepted protocol-relative logos. Keep those usable.
  const candidate = value.startsWith('//') ? 'https:' + value : value;
  try {
    if (new URL(candidate).protocol === 'https:') return candidate;
  } catch {
    // Invalid legacy values fall back to the installed logo.
  }
  return DEFAULT_PUBLIC_COMPANY_BRANDING.logoUrl;
}

export async function readCompanyProfile(prisma: PrismaService) {
  const row = await prisma.appSetting.findUnique({ where: { key: 'company' } });
  const saved = row?.value;
  const profile = {
    ...DEFAULT_COMPANY_PROFILE,
    ...(saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}),
  };

  for (const field of Object.keys(DEFAULT_COMPANY_PROFILE) as (keyof typeof DEFAULT_COMPANY_PROFILE)[]) {
    if (typeof profile[field] !== 'string' || !profile[field].trim()) {
      profile[field] = DEFAULT_COMPANY_PROFILE[field];
    }
  }
  profile.logoUrl = resolveLogoUrl(profile.logoUrl);
  return profile;
}
