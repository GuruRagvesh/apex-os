export const SALES_CRM_MASTER_COLLECTIONS = [
  'clients',
  'contacts',
  'trainers',
  'vendors',
  'service-lines',
  'leads-master',
] as const;

export type SalesCrmMasterCollection = (typeof SALES_CRM_MASTER_COLLECTIONS)[number];

export function isSalesCrmMasterCollection(value: string): value is SalesCrmMasterCollection {
  return SALES_CRM_MASTER_COLLECTIONS.includes(value as SalesCrmMasterCollection);
}

export const SALES_CRM_MASTER_ALLOWED_FIELDS: Record<SalesCrmMasterCollection, readonly string[]> = {
  clients: ['company_name', 'industry', 'company_size', 'website', 'city', 'country', 'gst', 'billing_address', 'shipping_address', 'primary_contact', 'relationship_status', 'remarks', 'account_tier', 'annual_revenue', 'owner_id', 'status'],
  contacts: ['first_name', 'last_name', 'email', 'phone', 'client_id', 'contact_type', 'designation', 'department', 'is_primary', 'is_decision_maker'],
  trainers: ['first_name', 'last_name', 'email', 'phone', 'linkedin', 'expertise', 'daily_rate', 'availability', 'certifications', 'city', 'skills', 'experience', 'past_clients', 'commercial_rate', 'mode_preference', 'travel_flexibility', 'recording_capability', 'feedback_rating', 'vendor_status', 'vendor_id', 'documents', 'remarks', 'owner_id', 'status'],
  vendors: ['company_name', 'services_provided', 'email', 'phone', 'gst', 'website', 'point_of_contact', 'payment_terms', 'vendor_contact', 'city', 'service_area', 'trainer_pool_strength', 'commercial_model', 'past_work', 'reliability_rating', 'remarks', 'owner_id', 'status'],
  'service-lines': ['name', 'category', 'service_type', 'technology_topic', 'description', 'status', 'remarks', 'owner_id'],
  'leads-master': ['company_name', 'service_interest', 'pipeline_stage', 'owner_id', 'converted_requirement_id', 'status'],
};
