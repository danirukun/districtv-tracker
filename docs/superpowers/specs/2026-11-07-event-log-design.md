# DistrictV2 Event log

Approved product design for the Event log page, the stored digests, and the rank override for Finana Ryugu. This document records the approved behavior. It is the source for the implementation plan.

## Goal

Add an Event log to the District V Season 2 tracker. The page lists short AI summaries of public #DistrictV2 posts. Newest entries come first. Entries are grouped by UTC day. Each entry links to the public X post or posts it summarizes. The page shows the last successful check time, and it shows a failure when the latest check did not succeed.

Hourly curation is a Grok Bot routine. The routine reads public posts with its built-in X tools. The Worker does not call X. The project does not add X API keys.

## Terms

- **Entry:** one AI summary. One entry can cite more than one public post when those posts report the same development.
- **Post time:** the timestamp of the source post. This is the only time the log treats as known.
- **Check:** one curation run of the routine.
- **Check time:** the time that run finished. This is not the post time.
- **Rank override:** a stored rank, such as Officer, that participant sync does not own.
- **Publish script:** the Cloudflare MCP `execute` function that validates a check and writes storage.

## Page

The page lives at `/events`. The existing site navigation gains one item, Event log. The page uses the current paper background, ink and tower colors, display type, and passport card treatment. Icons are Phosphor only. The page has no emoji and no em dash.

The page header states all of the following:

- The cards are AI summaries of public posts.
- The subject is a roleplay event.
- Promotions, crimes, arrests, and other plot points are story. They are not real-world reports or allegations.
- Each card names the model that wrote the summary and links to the source post.

Entries are grouped under day headings. The day is the UTC calendar day of the post time. The heading includes the label UTC. Each entry also shows the post time in the viewer's local zone, with the zone name and the UTC offset.

Each entry shows the kind, the summary, the people, the post time, the precision note, and one link per source post. The precision note says that the time is the source post time and that a separate event time is not known. The kind is one of: Promotion, Role change, Event, RP development.

The page has these states:

- **Loading:** a status spinner. The page does not show entries yet.
- **Ready:** the disclaimer, the check line, and the entries.
- **Empty:** a ready log with zero entries. The copy says that no entries are stored. It does not say the log is up to date.
- **Error:** the log could not be loaded. The page does not show a check time as if the load had succeeded.
- **Failed check:** the latest check failed. Entries from the last successful data stay on the page. The banner gives the failed check time and says the log was not updated. If no successful check is stored, the banner says that.
- **Load more:** the first response returns at most 20 entries. A button loads the next page. A failed load-more keeps the entries already shown.

The page does not use the words "up to date".

The stream timeline stays a DistrictV-only swimlane. The home page keeps the shared live card, the passport list, and the current filters. This feature does not change stream matching.

## Curation rules for the routine

The routine applies these rules before it publishes. Storage cannot see posts that the routine did not send.

- Read public #DistrictV2 posts with the built-in X tools.
- Combine posts that report the same development into one entry with more than one source.
- Skip routine stream announcements, memes, and claims the posts do not support.
- Keep major roleplay developments, promotions, role changes, and event announcements.
- Do not invent an entry, a person, a rank, or a time.
- Do not describe roleplay events as real-world crimes or allegations.
- Set the post time from the source post. Set precision to `post`.
- On a failed read, publish a failure. Do not publish an empty check. An empty check means the read succeeded and there was nothing new.

## Verified seed entry

One public post was read with the public X tool on 6 Nov 2026.

- URL: `https://x.com/FinanaRyugu/status/2118666175559106714`
- Post time: `2026-11-06T11:25:53Z`
- Author: FinanaRyugu
- Finana Ryugu plays Clover Field. The tracker occupation is Police. The call sign is 999.
- The post says she is promoted to Officer.
- Digest: `Finana Ryugu promoted to Officer`
- The promotion time is not known beyond the post time.

The Worker shows this entry when storage has no document yet. A later check may repeat the same entry. The publish script updates that entry. It does not create a second one.

## Rank override

The passport occupation line for Finana Ryugu becomes `Police · Officer · 999`.

- **Police** stays the occupation. Occupation filters and the Police group stay on Police. Officer is not a new occupation chip.
- **Officer** is the rank. It comes from the rank override.
- **999** stays the scraped call sign. The override does not set a call sign. An unknown call sign stays unknown.

The override stores provenance: the source URL, the post time, and a short note. Participant sync rewrites the participant rows. It does not own this override. A later scrape cannot remove Officer by rewriting the participant row. If a scrape clears the occupation, the override restores Police. If a scrape sets the occupation to the rank word Officer, the override keeps the Police group. If a scrape sets a different non-empty occupation, that occupation stays, and the rank stays Officer. A non-null call sign on an override is invalid and is not applied.

Search for the rank text finds the person. The stream platform, agency, and role filters keep their current meaning.

## Storage

Use the existing Workers KV namespace. Do not add a D1 table. Do not add a migration.

| Item | Value |
| --- | --- |
| Namespace name | `districtv-avatars` |
| Namespace id | `2a0ed014a88f4d3098b5c1755a0c4b72` |
| Worker binding | `AV` |
| Document key | `event-log:v1` |
| Status key | `event-log:status` |

`db:sync` deletes only `channels`, `hashtags`, and `participants`. It does not write these keys. Those deletes must stay on that allowlist.

The document holds the entries, the rank overrides, `lastSuccessAt`, and a `revision`. The status key holds the latest attempt. A failure writes the status key only. It does not replace the document. Invalid commands write nothing.

KV reads can lag a write by up to 60 seconds. The public read can lag another 60 seconds in the edge cache. Browsers do not cache the response.

There is no public write route. `POST /api/events` is not a writer. The only write path is the publish script through the Cloudflare MCP connector, which already has account access.

## Public read

`GET /api/events?limit=20&cursor=<entry id>`

- `limit` defaults to 20. The maximum is 50.
- The cursor is the id of the last entry the client already has. The next page is older entries.
- Sort is post time descending, then id descending.
- The body includes the disclaimer, the attribution, `timezone: "UTC"`, the check status, and the page entries.
- A KV read error returns HTTP 503. The body is `{ "ok": false, "error": "unavailable" }`. It has no successful check time.
- Any method other than GET returns HTTP 405.
- The participant read merges rank overrides into each person. A KV miss or a KV error still returns the cast. On a miss or a bad document, the Finana seed override is used. The cast response does not gain a new id field.

## Publish command

The routine sends one JSON command per run.

Successful check:

```json
{
  "op": "check",
  "checkedAt": "2026-11-07T13:00:00Z",
  "entries": [],
  "rankUpdates": []
}
```

Failed check:

```json
{
  "op": "fail",
  "checkedAt": "2026-11-07T14:00:00Z",
  "error": "X search failed"
}
```

A check entry uses the seed shape. The id is `x:` plus the status id of the first source. The script rejects a different id. Times use `YYYY-MM-DDTHH:mm:ssZ` or the same form with milliseconds. Stored times use the form without milliseconds. `checkedAt` must fall between `2026-11-01T00:00:00Z` and five minutes after the script clock.

The script rejects invalid dates, invalid URLs, emoji, em dashes, URLs inside summary text, a missing `roleplay` framing, a kind outside the allowed set, a precision other than `post`, a post time that is not the first source post time, duplicate ids, duplicate source URLs, a second entry that reuses a source URL, a rank update that sets a call sign, a numeric rank, and a rank source that is not on an entry. A rejected command leaves the stored document and the status key unchanged.

A repeated check with the same entries is a no-op when the check time is not newer. A newer empty check updates `lastSuccessAt` and does not remove entries. The script never deletes an entry. An older command does not move the latest attempt time backward. The first write from an empty key starts from the verified seed, then adds the command.

The script reads the document, applies the command, and writes only when the revision is unchanged. A revision mismatch returns `conflict` and writes nothing. The routine retries once.

The full key list, payload fields, and the MCP function are in `docs/event-log-operations.md`.

## Out of scope

- Merging or deploying this change, and any production KV write, in the implementation run.
- Enabling the hourly routine. The routine stays off until a deploy is verified.
- Changes to pull request 1, stream history, or agency names.
- New characters, new call signs, or a D1 migration.
- A public or unauthenticated write endpoint.
- Worker calls to X.

## Review

| Requirement | Design point |
| --- | --- |
| Passport page, newest first, grouped by day | `/events` and UTC day groups |
| Source links and last check time | Entry sources and status line |
| Hourly curation by the routine, not the Worker | No X client and no new cron |
| No public write, no hourly deploy | MCP publish script and KV |
| Duplicates, streams, memes, unverified claims | Routine rules plus storage duplicate rejection |
| Major RP, promotions, roles, events | Allowed kinds |
| AI attribution and roleplay framing | Disclaimer on the page and `framing: "roleplay"` |
| No invented events | Required source URL and post time |
| Append and upsert, keep data on failure | Document plus separate status key |
| Reject bad dates, URLs, and duplicates | `applyPublish` |
| Check time is not event time | `checkedAt` and `postedAt` |
| No migration if KV fits | Existing `AV` namespace |
| Sync must not wipe history | KV keys and the delete allowlist |
| No false current state | Failure banner, no "up to date" copy |
| Pagination | `limit` and `cursor` |
| Empty, loading, and error | Page states |
| Time zone labels | UTC day plus local zone |
| Finana seed and Officer rank | Seed entry and rank override |
| Police group stays, call sign not inferred | Override merge rules |
| Keep current participant rows | Read-time merge, no JSON rewrite |
| Do not depend on pull request 1 | New branch only |
