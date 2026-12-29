# employee-dashboard

KAMP Employee Dashboard. Runs inside monday.com as a private custom app and loads from this repository's GitHub Pages site.

It reads a monday board with the viewer's own monday login, so the page shows no schedule data outside monday.

**This repository is public. Never add keys, passwords, employee names or schedule data.** Anyone who can write here can change what runs in employees' browsers, so keep write access limited.

- `src/app.js`: the dashboard code. Edit this one.
- `src/activity.js`: counts the viewer's own posts and task edits on their projects' TT boards.
- `app.js`: built from `src/`. Do not edit by hand.
- `index.html`, `app.css`: page shell and styles.

To build: `npm install`, then `npm run build`.
