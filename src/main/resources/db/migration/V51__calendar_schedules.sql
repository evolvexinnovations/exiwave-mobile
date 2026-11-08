-- "Every day at 9 am" / "Mon, Wed, Fri at 6 pm" schedules (shop time zone), besides "every N minutes".
-- Rule text: "HH:mm DAYS ZONE", e.g. "09:00 MON,TUE,WED,THU,FRI,SAT,SUN Asia/Kolkata".
ALTER TABLE workflow ADD COLUMN schedule_rule varchar(120);
