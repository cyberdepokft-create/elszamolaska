# Cyber Depo – Elszámolások (GitHub feltöltés-barát + Netlify szinkron)

Ez a verzió **minden funkciót megtart** a NETLIFY ZERO MANUAL buildből, de úgy van összerakva, hogy **GitHub webes “Upload files” módszerrel is biztosan működjön**.

**Mi változott?**
- A teljes UI (CSS + JS) **be van ágyazva az `index.html`-be**, így nem tud “eltűnni” semmi mappázás miatt.
- A Netlify Function-ök **a gyökérben vannak**: `health.mjs`, `state.mjs`.
- `netlify.toml` úgy van beállítva, hogy a function-öket a gyökérből vegye.

## Belépés
- Felhasználó: `cyberdepo`
- Jelszó: `123321rewREW`

## Feltöltés GitHubra (web)
1. GitHub repo → **Add file → Upload files**
2. A ZIP-et csomagold ki, és **az összes fájlt** húzd be (a repo gyökerébe).
3. **Commit changes**

## Netlify deploy
- Netlify → **Add new site → Import from Git** → válaszd a repót → Deploy.
- Gyors teszt: `https://<site>.netlify.app/api/health` → `{"ok":true,...}`

## Export (táblázat)
- Excel (XLSX) export több munkalappal
- Fejléc + fagyasztás + szűrő + oszlopszélességek
- Ha az XLSX nem elérhető, automatikus CSV fallback
