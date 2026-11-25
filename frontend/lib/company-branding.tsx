'use client';

import { createContext, useContext, type ReactNode } from 'react';

import { fallbackBranding, type CompanyBranding } from './company-branding-data';

const CompanyBrandingContext = createContext(fallbackBranding);

export function CompanyBrandingProvider({ branding, children }: { branding: CompanyBranding; children: ReactNode }) {
  return <CompanyBrandingContext.Provider value={branding}>{children}</CompanyBrandingContext.Provider>;
}

export function useCompanyBranding() {
  return useContext(CompanyBrandingContext);
}
