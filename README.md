# Polara Studio site

- `/` — landing page (index.html)
- `/app` — the Polara planner (app/index.html). Data is saved in the browser on each device.
- `/api/ai` — AI for "Just say it" and the coaches. Add `ANTHROPIC_API_KEY` in Vercel → Settings → Environment Variables, then redeploy.

Deploy: drag this folder into a new GitHub repo and import it on vercel.com/new, or run `npx vercel` inside this folder.
