# Backend

Push to `main` to deploy (after Verify passes). Check first: `npm run check`.

| Change                                   | Where                                                                       |
| ---------------------------------------- | --------------------------------------------------------------------------- |
| Admins, rate limits                      | `wrangler.jsonc`                                                            |
| Room defaults, timers, hidden numbers    | `shared/default-settings.ts`                                                |
| Lobby choices, max players, room closing | `shared/settings.ts`                                                        |
| Guest names                              | `shared/guest-names.ts`                                                     |
| Game record limits                       | `server/recording.ts`                                                       |
| Built-in maps                            | `shared/maps/builtin.ts`                                                    |
| Rules, bots, bot runs                    | `docs/rules.md`, `training/README.md`, [training/RUNS.md](training/RUNS.md) |

```sh
node scripts/repo-cost.mjs                # lines of code, Claude cost (estimate)
npm run dev                               # run locally
npm run share                             # temporary public link
npm run deploy                            # deploy by hand
npm run boards                            # refresh training boards
node training/run.mjs eval --games 2000   # bot strength
node training/run.mjs records-fetch       # download game records
```

Live logs: Cloudflare → Workers → `play` → Observability. Deploy secrets (GitHub): `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.
