# GlowVanilla Store

1. Discord Developer Portal -> your application -> OAuth2 -> add redirect: `BASE_URL/auth/callback`
2. Copy `.env.example` values into your host's environment variables (Render: Environment tab).
3. `npm install && npm start`
4. Sign in with a Discord account whose ID is in `config.js` (`staffIds`) or `ADMIN_IDS`. A Staff Panel button then appears in the navbar.

Data lives in `DATA_DIR/db.json`. On Render, attach a Disk and set `DATA_DIR` to its mount path, or data resets on each deploy.
