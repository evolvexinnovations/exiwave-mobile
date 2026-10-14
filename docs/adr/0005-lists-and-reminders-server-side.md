# ADR-0005: Shopping lists and reminder metadata live server-side
Status: accepted (documented exception to device-first). Lists are shared with other people and synced
across devices, which requires a server copy; reminders need a server-side due time to deliver a push.
Stored: list name, item text/quantity/completion, reminder label/due/timezone. Not stored: notes, history
of @exi conversations. Deleted with the account; included in the export.
