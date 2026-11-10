# Event log operations

The Event log is public data. The page reads it. The Grok Bot routine writes it. This run does not deploy the Worker, does not write production KV, and does not enable the hourly routine.

## Storage

Use the existing Workers KV namespace. Do not add a D1 table and do not run a migration.

| Item | Value |
| --- | --- |
| Namespace name | `districtv-avatars` |
| Namespace id | `2a0ed014a88f4d3098b5c1755a0c4b72` |
| Worker binding | `AV` |
| Account path | `/accounts/{accountId}/storage/kv/namespaces/2a0ed014a88f4d3098b5c1755a0c4b72` |
| Document key | `event-log:v1` |
| Status key | `event-log:status` |

`event-log:v1` holds entries, rank overrides, `lastSuccessAt`, and `revision`. `event-log:status` holds the latest attempt. A failed check writes only the status key. An invalid command writes nothing.

Participant sync (`scripts/db-sync.mjs`) may delete only these tables:

- `channels`
- `hashtags`
- `participants`

That sync does not read or write the two KV keys. Do not add a `DELETE` for any other table.

KV can take up to 60 seconds to show a write in every location. The public read also keeps an edge copy for 60 seconds. Browsers are told not to cache it.

## Who writes

The only write path is the Cloudflare MCP `execute` tool. The code is `scripts/event-log-publish-execute.js`. It is an async arrow function. Replace the line `const command = null` with one command object, then run that function. Do not deploy a new Worker for a check. Do not add a public `POST` route. Do not call X from the Worker. Do not put an X API key in the Worker.

The script reads the document, validates the command, and writes only when the revision is unchanged. If the result is `conflict`, run the same command once more. Do not write the key with any other request. A direct `PUT` can delete history.

One routine run at a time. The script does not delete entries.

Regenerate the script after a change to `worker/event-log-core.js`:

```bash
node scripts/event-log-connector.mjs
```

## Commands

A check means the read of public posts succeeded. An empty `entries` array means there is nothing new. It does not mean the read failed.

```json
{
  "op": "check",
  "checkedAt": "2026-11-07T13:00:00Z",
  "entries": [],
  "rankUpdates": []
}
```

A failure means the read did not succeed. Send this instead of an empty check. The stored entries stay in place.

```json
{
  "op": "fail",
  "checkedAt": "2026-11-07T14:00:00Z",
  "error": "X search failed"
}
```

`checkedAt` is the check time. It is not the post time. Use `YYYY-MM-DDTHH:mm:ssZ`. It must be on or after `2026-11-01T00:00:00Z` and no more than five minutes after the script clock.

The first successful check from an empty key stores the verified Finana Ryugu entry, then adds any entries in the command. A later check keeps every stored entry. Repeating an entry with the same source post updates that entry. It does not create a second row.

## Entry

```json
{
  "kind": "promotion",
  "framing": "roleplay",
  "summary": "Finana Ryugu promoted to Officer",
  "subjects": [{ "vtuber": "Finana Ryugu", "character": "Clover Field", "participantId": "finana-ryugu" }],
  "sources": [{ "url": "https://x.com/FinanaRyugu/status/2118666175559106714", "postedAt": "2026-11-06T11:25:53Z", "author": "FinanaRyugu" }],
  "postedAt": "2026-11-06T11:25:53Z",
  "eventAtPrecision": "post",
  "model": "Grok",
  "note": "Post time only. The post says Finana Ryugu is promoted to Officer. It does not give a separate time for the promotion.",
  "participants": ["finana-ryugu"]
}
```

Rules the script enforces:

- `framing` is `roleplay`.
- `kind` is `promotion`, `role_change`, `event`, or `rp`.
- `eventAtPrecision` is `post`. `postedAt` equals the first source post time. Do not send a separate in-world time.
- The source URL is `https://x.com/{handle}/status/{id}` or the same path on `twitter.com`. The script stores the `x.com` form.
- The id is `x:` plus the status id of the first source. A different id is rejected.
- One entry can cite more than one post when those posts report the same development. The same status URL cannot belong to two entries.
- Summary, note, and model are required text. They cannot contain an emoji, an em dash, or a URL. The summary limit is 200 characters.
- `participants` is optional. When present it is a list of at most six unique participant ids (`^[a-z0-9-]{1,80}$`). The hourly publisher sets it to the people the card should show. Omit the field to leave a stored list unchanged. An empty list clears it. A bad id rejects the whole command. `docs/event-log-participant-backfill.json` is a one-off check for entries that were stored before this field existed. Publish that command through the validated publisher. Do not write the KV key by hand.
- A bad entry rejects the whole command. The previous document stays.

The verified seed above is already in the Worker. The public page shows it when the document key is missing. The post time is the only known time for that promotion.

## Participant backfill

`docs/event-log-participant-backfill.json` is one check command for the 29 entries stored at `2026-11-10T12:55:29Z`. Publish it with the validated publisher. Do not write the KV document by hand.

Each id is the avatar path stem. The database sync sets `participants.id` from that stem. The current public participants response does not include `id`, so the stem is the id you can check. No stem in this command is a `-2` duplicate.

The entry `x:2119718900648866267` says Tim, Panny and Alpha are hired. The stored note says only Tim is matched to a VTuber. The command sets `jurard-t-rexford` only.

Publish this file only while those entry texts are unchanged. The command writes the snapshot text. A check time that is not newer than `lastSuccessAt` does not move `lastSuccessAt` backward. Entries that are not in the file stay in the log.

## Rank override

Send a rank only when a source post states it. Do not send a call sign. A call sign value is rejected. A rank that is only digits is rejected. The source URL must already be on an entry in the document.

```json
{
  "vtuber": "Finana Ryugu",
  "participantId": "finana-ryugu",
  "character": "Clover Field",
  "occupation": "Police",
  "rank": "Officer",
  "callSign": null,
  "sourceUrl": "https://x.com/FinanaRyugu/status/2118666175559106714",
  "postedAt": "2026-11-06T11:25:53Z",
  "note": "Rank from the public post. Occupation stays Police. Call sign is not set by this override."
}
```

The participant response keeps the scraped call sign. An unknown call sign stays unknown. Police stays the occupation group. Officer is the rank. If a scrape clears the occupation, the read restores Police. If a scrape writes the rank word into the occupation, the read keeps the Police group. A different non-empty occupation from the scrape stays, and the rank stays.

Do not put Officer into `role` in `src/data/districtv.json`. The rank is applied when `/api/participants` is read.

## Public read

`GET /api/events?limit=20&cursor=<entry id>`

`limit` defaults to 20 and cannot be higher than 50. The cursor is the id of the last entry the client already showed. The next page is older. Any method other than GET returns HTTP 405. A KV read error returns HTTP 503 and `{ "ok": false, "error": "unavailable" }`. That body has no successful check time.

A good body has:

- `ok`
- `disclaimer`
- `attribution`
- `timezone` (`UTC`)
- `lastSuccessAt` (null until a check succeeds)
- `status.lastAttemptAt`, `status.lastStatus` (`none`, `ok`, or `failed`), `status.lastError`, `status.lastSuccessAt`
- `degraded` when the stored document is not valid. The verified seed is shown and `lastSuccessAt` is null.
- `page.limit`, `page.nextCursor`, `page.total`
- `entries`

The page must not say the log is up to date. A failed status newer than `lastSuccessAt` is a failed check. The entries on screen are the last good document, or the verified seed when no document exists.

## Curation rules

The routine reads public posts with its built-in X tools. It does not ask the Worker to read X.

- Combine posts that report the same development into one entry.
- Skip routine stream announcements, memes, and claims the posts do not support.
- Keep major roleplay developments, promotions, role changes, and event announcements.
- Do not invent an entry, a person, a rank, or a time.
- Do not describe roleplay events as real-world crimes or allegations.
- On a failed read, send `op: "fail"`.

## Production steps this run does not do

1. Merge the pull request.
2. Deploy the Worker so `/events` and `GET /api/events` are on `https://districtv.danirukun.com`.
3. Confirm the `AV` binding still points at namespace `2a0ed014a88f4d3098b5c1755a0c4b72`.
4. Run one publish script check after the deploy. The first check from an empty key stores the seed and sets `lastSuccessAt`.
5. Enable the hourly Grok Bot routine only after that deploy is verified.

Until step 2, the live site does not show this page. Until step 5, nothing runs every hour. The local preview and the tests use the verified seed without a production write.
