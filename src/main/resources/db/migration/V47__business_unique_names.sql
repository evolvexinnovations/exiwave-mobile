-- No two businesses may carry the same name (ignoring case, spaces and punctuation). The key is computed by the server
-- (BusinessAccount.nameKey); accounts made before this rule get theirs at start-up, where an existing clash keeps its
-- name but is given a distinct key, so this migration never fails on old data.
ALTER TABLE business_account ADD COLUMN name_key VARCHAR(120);
CREATE UNIQUE INDEX ux_business_account_name_key ON business_account (name_key);
