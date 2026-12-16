# Kishona's Inners Store — Task tool

Staff record a task by voice; Devi or Shibi press Proceed; staff press Complete on the shop's task board.

- `index.html` — **Task creation** (phones): pick your name, tap the mic, speak, listen back, send
- `admin.html` — **Admins' deck** (phones): sign in with name + PIN, Proceed, listen, remove duplicates
- `board.html` — **Task board** (big screen in the shop): Waiting / Go ahead / Done today, with Complete
- `dashboard.html` — old link, forwards to the Admins' deck
- Data, voice notes and the Gemini key live in the Store Dashboard Google Apps Script app; nothing secret is in this site.

When `common.js` or `style.css` changes, raise the `?v=` number where the three pages load them, so phones and the shop screen never mix an old shared file with a new page.
