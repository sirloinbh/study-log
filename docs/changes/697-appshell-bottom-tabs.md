# #697 AppShell bottom-tabs

design-system 1.5.0 (project-standards#1487, #1497).

- `AppShell navigation="bottom-tabs"`: the header menu button is hidden under md (the bar's More tab opens the pages) and the shell reserves the bar's 3.5rem plus the bottom inset, so a short phone page is exactly one screen tall.
- Removed the local `SafeAreaSpacer` and its use in `MobileNav`; it made every phone page scroll.

Verification: `npm run check`.
