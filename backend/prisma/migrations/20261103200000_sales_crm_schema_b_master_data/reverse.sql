-- WP-04 / Schema B reversal.
-- DISPOSABLE LOCAL OR INTEGRATION DATABASES ONLY.
-- Staging and production rollback must restore the verified pre-migration dump
-- unless a separately reviewed change plan explicitly approves this script.

BEGIN;

DROP TABLE IF EXISTS "sales_crm_trainer_feedbacks" CASCADE;
DROP TABLE IF EXISTS "sales_crm_trainer_activities" CASCADE;
DROP TABLE IF EXISTS "sales_crm_client_notes" CASCADE;
DROP TABLE IF EXISTS "sales_crm_client_followups" CASCADE;
DROP TABLE IF EXISTS "sales_crm_client_activities" CASCADE;
DROP TABLE IF EXISTS "sales_crm_client_trainers" CASCADE;
DROP TABLE IF EXISTS "sales_crm_contacts" CASCADE;
DROP TABLE IF EXISTS "sales_crm_lead_master_records" CASCADE;
DROP TABLE IF EXISTS "sales_crm_service_lines" CASCADE;
DROP TABLE IF EXISTS "sales_crm_vendors" CASCADE;
DROP TABLE IF EXISTS "sales_crm_trainers" CASCADE;
DROP TABLE IF EXISTS "sales_crm_clients" CASCADE;

DROP TYPE IF EXISTS "SalesCrmTrainerAvailability";

DELETE FROM "_prisma_migrations"
WHERE migration_name = '20261103200000_sales_crm_schema_b_master_data';

COMMIT;
