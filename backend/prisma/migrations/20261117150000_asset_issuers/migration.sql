-- Who can be named as "Issued by" / "Received by" on asset forms: Komal
-- (finance@) and Shubham Suryawanshi's admin login (hr@). Not the CEO, not
-- super admin. Stored as work emails so it carries across databases; admins
-- change it later in Inventory -> Quick actions -> Who issues assets.
-- Data only. Never overwrites a list someone has already set.
INSERT INTO "app_settings" ("id", "key", "value", "updatedAt")
VALUES ('asset-issuers', 'assets.issuers', '{"emails": ["finance@technoedgels.com", "hr@technoedgels.com"]}'::jsonb, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
