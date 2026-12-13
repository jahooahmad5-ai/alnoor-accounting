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
