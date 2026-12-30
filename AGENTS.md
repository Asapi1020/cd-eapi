# Repository notes

- This project exposes Vercel API Functions from `api/` and uses `src/` for domain, use-case, adapter, and infrastructure code.
- MongoDB data is split across `record` (legacy full record), `matchRecord` (match-level data), `userRecord` (player-level data), and `steamUserCache`.
- `matchRecord.timeStamp` is a BSON Date and is the source of truth for date range filters. `record.matchInfo.timeStamp` is stored as an ISO string and should not be used for indexed date comparisons without accounting for its type.
- Keep MongoDB index definitions in `src/infra/MongoDB.ts` aligned with actual query filters, joins, and sort orders. Index setup must be idempotent and shared across requests; `createContext()` is called for each API request.
- Reuse the MongoClient connection in `src/drivers/mongoClient.ts`. Creating a new client for every request also creates a new connection pool and defeats process-level initialization caches.
- The API contract is documented in `README.md`. Update it when routes, parameters, authentication, environment variables, or local development instructions change.
