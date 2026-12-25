## 2026-12-21 • Violet public site

Applied the approved hero and violet theme to the Next.js public site. New browsers default to dark. Saved pq-theme preferences still apply. Run npm run dev -- -H 127.0.0.1 -p 3240 for the app. The original review/index.html is the earlier concept only.

Verified TypeScript, 21 tests, and desktop and phone renders of home, coins, launch, protocols, board, rewards, transparency and docs. Screenshots in review use the route name and viewport width. No database was configured. Connected wallet states, individual launched coin pages and live payouts remain unverified. No deployment or changes to financial logic.

## 2026-12-21 • Interior redesign

Replaced independent scrolling panes on the public routes with full-width headers, document scrolling, compact coin filters, a searchable token directory, a creator form with sticky preview, protocol comparison, wallet lookup, analytics and chapter navigation. Removed the ink slider and its stored preference handling. Theme toggle stays at top right. Verified TypeScript, 21 tests, desktop and phone captures, filters, board search, protocol selection, docs anchors and theme persistence. Narrow tables scroll inside their wrappers. Live wallet and coin states still require data.
