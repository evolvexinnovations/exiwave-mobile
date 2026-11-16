-- The web browser that started a link (User-Agent, cut to 512). On approval it names the new linked device
-- ("Chrome on Windows") instead of the generic "ExiWave Web".
ALTER TABLE device_link ADD COLUMN user_agent VARCHAR(512);
