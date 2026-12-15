# frontend/site
1. Tokens, fonts and component CSS are copied from frontend/hackaton. GoogleSansMono-Bold.woff2 is still missing (fonts.css references it); copy it to public/fonts/.
2. Add `"frontend/site"` to root `package.json` workspaces, then `npm install`.
3. `npm run dev -w frontend/site` runs on mock data. Set `VITE_USE_MOCK=false` to use the real API.
4. Fill `src/data/site.js` (stats, WhatsApp/social links).
