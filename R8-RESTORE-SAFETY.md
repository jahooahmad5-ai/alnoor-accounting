# R8 restore safety hold
Status: containment only; production release HOLD. No hosted database changes.
Observed in independent R8.1 QA: an offline document entered the restored ledger on reconnect, and a synchronized representative document disappeared without notice.
Root cause: replaceLedgerSafely only inspects the current device queue; it saves the restored ledger as ordinary dirty records. sync pushes before pulling. A newly created offline document has no previous server revision and can be accepted after the restore.
Containment: refuse all destructive replacement (file, local snapshot, cloud snapshot, reset) while associated with any company. Keep backup creation/download available. Unlinked local restore remains available under existing checks. This is not a permanent fix and does not protect legacy clients; no production deployment authorized.

## Required permanent protocol
- Add server-maintained per-company restore generation, with owner authorization, transactional restore, idempotency key and audited event. Lock the same company scope for ALL write paths and reject stale/unknown generation on server, not just client; forbid legacy bypass. No reliance on client clocks. Preserve numbering high-water marks.
- Reconcile exact server baseline, verify backup identity and tenant, retain protected pre-restore backup, and explicitly approve cutover. No cross-company restore without a separate authorized import workflow.
- Persist the generation with each queued operation and rejected/stashed record at creation. On mismatch, preserve all original pending records in a durable company-and-user-scoped recovery archive; never relabel them with the new generation or auto-upload. Require explicit reconciliation by authorized manager; make retries idempotent.
- Notify each representative after a restore, including removal of previously synchronized own documents, without revealing other parties' financial data. Persist notice and acknowledgement across reloads. Preserve confidentiality of archives.
- Test two offline devices, simultaneous writes during restore, stale direct writes, new device, duplicate retry, partial network failure, storage failure, wrong tenant, private sales, receipt links, stock and balances, numbering, and restore rollback using synthetic records. Do not lift hold until server and actual device tests pass.

## R-3: cross-company file restore
Independent QA reported server isolation passed, but a raw exported A ledger was imported by B and synchronized. This is an import/provenance defect, not evidence of unauthorized server access. New linked exports carry a company label, and mismatched labelled files are rejected. Local snapshots record their source; unknown legacy files must never be treated as verified tenant backups. The current linked restore hold still blocks ALL legacy and same-company files. Provenance is not cryptographic or a server authorization check; do not lift the hold until server verification and authorized recovery/import are implemented. Emergency raw recovery files and older snapshots remain unverified. Device-to-device cross-tenant test remains outstanding.

## R-2 notification containment
A representative now receives a persistent, company/user-scoped notice when a formerly visible own invoice or voucher disappears during a verified private projection refresh or an explicit tombstone / complete-scope reconciliation. Unsynchronized records and stock-only documents are excluded. Notice metadata is persisted before removal and contains record keys only; the display does not claim that a restore occurred. Acknowledgement is durable. This does not replace a server-issued restore event or cover devices that never had the removed record. Full generation protocol and physical device checks still required.

## Regression test reconciliation
The first R8.2 full browser run reported 210 pass / 2 fail. Both failed assertions expected the old destructive cloud-linked reset or local snapshot restore to succeed. They are replaced by explicit linked-denial tests (unchanged live/disk/rescue and no writes) and separate local-only successful reset, restore and undo tests. No production code is loosened. Results are pending until the new commit completes CI.

## Restore generation experiment (R-1 foundation)
CI at 544168a: 214 browser tests passed, zero failed; database suite passed. New separate disposable PostgreSQL prototype introduces per-company generation, guarded record batch and a shared transaction lock, with legacy record DML/RPC denial. It simulates a generation boundary (not a restore) and tests stale/unknown generation, cross-company access, current generation and retry. This is intentionally in tests/sql, not a deployable migration; no hosted QA or production changes. Remaining: actual atomic restore with verified backup, idempotency and audit; all other writes (including rejected-edit queue and numbering) reviewed; client queue generation capture and durable quarantine/reconciliation; concurrency tests; authenticated server restore events and device tests. No relabelling of stale queues and no activation authorized.

## R8.3 (branch fix/r8-3-server-fence-recovery, v7.64) — not applied to any hosted database
- `db/r8_3_restore_fence.sql` (also the last section of `supabase.sql`): API writes to `records` need protocol 2 and the current restore generation; owner-only `emergency_restore` archives the previous rows and bumps the generation in one transaction.
- Order: deploy the 7.64 frontend first, then apply the SQL. Once applied, older clients cannot upload until updated (their queue stays on the device).
- Rollback of the fence: `drop trigger records_restore_fence on public.records;`
- Client: stale-generation queues are quarantined on the device and never auto-uploaded.
- Not verified: end to end against a hosted or PostgREST server, real phones, concurrent writes during a restore, the ALN-015 write gate. Companies, backups and other tables are not fenced. No server-side re-authentication beyond owner + typed company name.

## R8.4 — v7.65 verified restore UI (development only)
- Apply R8.3 and R8.4 migrations in isolated QA only after a compatible QA frontend is available; never activate R8.3 alone as a live restore path. R8.4 revokes the raw restore RPC from API users. Local/file and old client-created cloud backups remain downloadable but cannot replace a linked ledger.
- Owners can manually capture a server-origin snapshot after successful synchronization, list snapshots and restore one by its server ID. No caller-supplied ledger is sent. A request UUID is stored per company/user before sending; an uncertain result blocks normal sync until the same request is retried. The response is followed by generation reconciliation and synchronization, not relabeling queued changes.
- Verified snapshots are of committed server data, not a guarantee of all offline records or complete semantic accounting validation. Existing backups are not automatically promoted; automatic verified daily captures and retention/recovery UX remain to be designed. Existing pre-restore archives remain server-side.
- Release HOLD: exercise actual PostgREST with R8.3+R8.4, full accounting validation, simultaneous write/restore and rollback, all write paths, real old/new devices, tenant isolation, and lost response/reload. No hosted database changes or deployment authorized.

### R8.4 QA deployment checkpoint — 2026-12-13
- Source ebc43a3: GitHub Actions run 49104470564 completed successfully (219 browser tests passed, zero failed; database suite passed). Focused restore UI and isolated QA bundle run 49104470639 also passed.
- QA-only deployment requested; this documentation-only commit leaves application assets and SQL unchanged. Confirm the QA Worker serves v7.65 before applying the QA database migrations. Production release remains HOLD; actual hosted restore, concurrent writes, old/new physical devices and accounting reconciliation still require validation.
