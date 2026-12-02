# BuiltDiff To-Do

## Held for pre-release (behind feature flags, code kept)
- [ ] Transform photo upload + body scan (privacy risk, AI quota, overlaps physique analysis)
- [ ] Community challenges (needs moderation, reporting, UGC rules)
- [ ] Supplement guide (health claims, country-specific regulation)
- [ ] Sleep tracker (manual-only without wearable data, low value at launch)
- [ ] Face/jaw exercises (niche, hard to make credible, easy to add later)

## Kept for now
- [ ] Water tracker + BMI auto-calculate (part of #24)
- [ ] Everyday tab (confirm what it does before launch)

## Bugs
- [ ] 1. Onboarding goal icons show text ("fire", "dumbbell") instead of icons
- [ ] 2. Avatar missing in the onboarding picker
- [ ] 3. Gender doesn't save at registration
- [ ] 4. Physique profile output is messy, needs clean formatting
- [ ] 5. Delete any plan, even the only one

## Meals
- [ ] 6. Full currency list for every supported country
- [ ] 7. Real-time ingredient prices (home-cooked), shakes and energy bars priced separately

## UX and UI
- [ ] 8. Wireframe, then mockup, then rebuild (START HERE)
- [ ] 9. Accessibility: disability options at signup and in settings
- [ ] 10. Icons up to universal standard
- [ ] 11. Fewer clicks everywhere
- [ ] 12. Location search fix
- [ ] 13. Browser autocomplete and clearing fields on logout
- [ ] 14. Easy-access hub on the dashboard
- [ ] 15. Proper light mode colors
- [ ] 16. Contextual icon colors in dark mode
- [ ] 17. Font size fix
- [ ] 18. Translations: Yoruba, Hausa, Igbo, Pidgin, French, then global (coach replies in chosen language)

## Training features
- [ ] 19. Exercise animations and correct images
- [ ] 20. Warm-up and cooldown
- [ ] 21. Difficulty feedback after workouts
- [ ] 22. Badges
- [ ] 23. Exercise swap
- [ ] 24. Simple water tracker, BMI auto-calculate, share workout card

## Infrastructure and security
- [ ] Auth on /api/ai + per-user rate limit (done in code, needs deploy test)
- [ ] 25. Switch back to Anthropic when funded (blocked on funding)
- [ ] 26. Move admin panel server-side
- [ ] 27. Apple OAuth (needs $99 dev account)
- [ ] 28. Full Supabase backend migration
- [ ] 29. Supabase security warnings: leaked password protection, revoke rls_auto_enable
- [ ] Review Supabase RLS policies (anon key is public, RLS is the real protection)
- [ ] Remove duplicate Google Fonts link
- [ ] Remove user-scalable=no from viewport tag
- [ ] Add SRI hashes or pin CDN script versions
- [ ] Check EmailJS domain restrictions and rate limits
- [ ] Split CSS/JS out of builtdiff.html

## Suggested order
1. Feature flags, hide the held features
2. Quick bugs (1-5)
3. Security (26, 29, RLS review)
4. Design work (8), then 10-18 and 4
5. Everything blocked on outside decisions (25, 27, 28) waits
