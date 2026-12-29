-- 29 Dec 2026 (owner: group "Seen by" / blue ticks missing in Exi Stars — that group's admin had turned read
-- receipts and delivery info off on 5 Dec, so the server sent nothing; "make it on by default in mobile and web,
-- if they want they can turn off"). New groups already start with everything on (GroupSettingsDefaults, V58).
-- This turns read receipts, read times and delivery info back ON once for every existing group, including the ones
-- an admin had switched off; an admin can switch them off again in Group settings. A member who turned off read
-- receipts in their own privacy settings is still never shown as a reader.
UPDATE group_chat
   SET show_read_receipts   = TRUE,
       track_read_receipts  = TRUE,
       show_read_timestamps = TRUE,
       show_delivery_info   = TRUE
 WHERE show_read_receipts = FALSE OR track_read_receipts = FALSE OR show_read_timestamps = FALSE OR show_delivery_info = FALSE;
