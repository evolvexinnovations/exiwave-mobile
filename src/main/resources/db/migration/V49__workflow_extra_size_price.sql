-- Very big workflows: the Large band includes up to max_units units; every further 10 units (or part of 10) adds
-- amount_paise to the month. Change both in Admin → Pricing. Months already paid keep their price.
INSERT INTO connect_price (code, label, max_units, amount_paise, sort_order)
VALUES ('XL_PER_10', 'Each extra 10 units above Large', 60, 14900, 40)
ON CONFLICT (code) DO NOTHING;
