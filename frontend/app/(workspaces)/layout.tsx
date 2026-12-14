// Sales CRM and HRMS open inside the main Apex screen (owner, 14 Dec 2026): the same sidebar,
// top bar, sign-in check and page frame as every other page. The addresses do not change
// (route groups are not part of the URL); /sales-crm keeps its own access gate in its layout.
export { default } from '../(dashboard)/layout';
