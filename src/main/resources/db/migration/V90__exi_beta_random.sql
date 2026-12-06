-- 6 Dec (owner): the Exi beta is a random draw — about 1 in every 200 people gets Exi (10 prompts a day),
-- not the first 200. Each person is drawn once, the first time they use Exi, and the result is kept.
ALTER TABLE exi_access_settings ADD COLUMN beta_one_in INT NOT NULL DEFAULT 200 CHECK (beta_one_in >= 1);
ALTER TABLE exi_beta_seat ADD COLUMN won BOOLEAN NOT NULL DEFAULT TRUE;
-- Places handed out first-come under V89 are re-drawn with the new rule.
DELETE FROM exi_beta_seat;
COMMENT ON COLUMN exi_access_settings.beta_seats IS 'Unused since V90 (the beta is a 1-in-beta_one_in draw).';
