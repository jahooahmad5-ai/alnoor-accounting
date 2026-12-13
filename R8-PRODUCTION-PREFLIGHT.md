# R8 — production preflight (NOT authorized to deploy)
 
## Evidence and scope
- QA app exact commit 86fbbb6a0b71e64be6c049f2130fe0e418a936da; full CI 49073256418: 209 browser tests passed, zero failed, database job passed. Isolated QA bundle and focused stock test run 49073256485 passed.
- R8 has been opened on the user's mobile with the QA banner. Independent authenticated end-to-end testing, two physical devices and physical printing/WhatsApp remain pending.
- Main baseline 274fb8f1a8fe62e1f83f06a2afab15c17ce22018; candidate is 165 commits ahead. Do not fast-forward or merge QA branch into main.
- No new features. No historical reposting, period close, price guards, optional FX/cost settings or company-wide policy activation as part of basic release.

## Build a separate release candidate
1. Create from reviewed main baseline; port the approved runtime assets and tested fixes, not QA config.js, QA wrangler.jsonc, QA builder, or QA-only workflows. Use production configuration from main only in the authorized production build; never publish production config in QA.
2. Keep a distinct version and cache namespace for release. Verify all app/print assets, offline first visit, upgrades with pending local changes, config and destination, and no QA identifiers in the production bundle. Re-run the entire suite against the actual candidate, not just R8.
3. Do not publish this candidate to production or register a production service worker before authorization.

## Database migration preflight
- Do not execute supabase.sql wholesale on production. Compare installed schema and exact functions/policies/triggers with the candidate using an explicitly authorized read-only inventory; no production access has been performed for this preflight.
- Rehearse on isolated synthetic legacy records: base schema delta (audit, required indexes, permission helpers, identity and privacy interfaces), then ALN007, ALN008, ALN013, ALN015 document compare-save, document batch, record batch in dependency order. Review whether definitions already exist, extensions and role privileges. Ensure all three RPCs are installed before new clients upload.
- Leave ALN018 performance optimization and ALN026/027/028 period protections unapplied for the basic release; ALN015 write gate is not active in QA and must not be enabled without compatibility and offline-device cutover tests. Legacy writers can otherwise bypass compare-and-save, so mixed versions are not certified safe. Prevent mixed-version writes operationally or delay rollout; do not silently discard unsynced operations.
- Existing optional features and policies must retain prior settings; no backfill or reset of records, identities, or accounting costs. Rehearse with synthetic existing data, including duplicate timestamps and legacy document IDs. Snapshot and compare IDs, raw financial fields, per-account balances, stock, document counts and pending queues. Verify restored backup actually opens and reconciles.
- Rehearse old→new app, old clients with new server, new clients with restored server, interrupted migration, and recovery of pending local edits. Record exact schema and client compatibility results. No customer data used.

## Cutover and rollback gates
- Owner approves separately after independent QA, physical two-device and print/WhatsApp checks. Before cutover, all participating devices must sync or export verified pending work; do not assume one device's empty queue represents all devices.
- Obtain authorized protected backups of server and device data; establish actual restore capability and capture previous frontend asset version and exact SQL definitions/permissions. No destructive changes to production during prep.
- Stop writes in the affected pilot scope for cutover; verify no lost or duplicate documents and reconcile financial balances. Do not promise zero downtime. If old clients cannot be fenced safely, do not roll out.
- Roll back frontend only if the previous client is compatible with current schema and pending data; otherwise keep writes blocked, preserve new writes and investigate. Do not blindly restore a pre-update database over later transactions. Restore schema definitions only after testing exact reversibility; keep audit and any new financial records.
- Stop release on lost/duplicate invoice, mismatched balance, access leak, restore failure or unreviewed compatibility gap.
 
Status: planning only; no production access, deployment, schema mutation or merge.
