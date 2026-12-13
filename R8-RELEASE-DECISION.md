# R8 basic release — evidence and hold points
Status: HOLD production deployment; synthetic preflight passed. No new feature work required for the currently scoped preflight.

## Verified
- Approved QA app: 86fbbb6a0b71e64be6c049f2130fe0e418a936da. Actual browser suite 209/209 at run 49073256418.
- Sealed dry-run build: 48 allowlisted assets; 7 configuration/origin guard checks and simulated offline/cache upgrade passed at run 49080603527. Placeholder .invalid origin deliberately prevents deployment. This is not a deployable production artifact.
- Legacy queue browser rehearsal: 2/2 at run 49080603478. New offline document survives simulated legacy metadata upgrade and syncs once; old edit without a known version remains pending and cannot overwrite server state. Mock cloud, not a physical upgrade.
- Isolated PostgreSQL rehearsal run 49080603471, job 150974516743: 10/10 checkpoints. Legacy backup/restore and migration preserve rows and revisions; new write, stale conflict, retry, tenant isolation, postwrite restore; direct authenticated insert/update/delete rejected after proposed write fence; authorized versioned save/soft-delete/representative sale succeed.
- Fence tested on disposable recovered PostgreSQL only. Not activated on hosted QA or production. Without it legacy direct writes bypass revision control. No production schema or settings inspected or changed.
- Independent Claude browser acceptance reported by owner: R8 accepted for limited first-shop pilot WITH private_sales enabled. Manager and two representatives: 41 invoices converge without loss/duplication; stock 1 valued 100; customer debt 240; supplier debt 3800; main cash 1630; representative cash A 1250, B 360, C 530, D 530; sales 5040, cost 4200. Server denied unauthorized financial reads/writes; old hidden data removed on sync in tested browser; representatives retain stock-only movements. Physical devices, physical print and this independent tester's restore remain untested. No production authorization.
- Separate hosted QA rollback checks: 69 projected rows including 36 other-party stock-only invoices, no tested financial field leaks; cash/credit sale and receipt accepted, retries unchanged, manager sees all three, rollback confirmed no temporary records. These were SQL tests, not browser tests.
- Privacy must be explicitly enabled per company using set_sales_privacy by authorized manager; no UI toggle. Use unique representative identities and clean representative browser profiles; manager-device historical local backups are not certified scrubbed. Never clear a profile with pending work or unverified backup.

## Remaining release gates (not a new feature backlog)
1. Representative acceptance received. Restore QA email-confirmation setting after test and rotate temporary QA credentials. Do not copy QA authentication settings to production. Review safe representative provisioning before production; disabling email confirmation globally is not automatically approved. Verify private_sales before representative handoff for each pilot company.
2. Real two-device offline/reconnect and physical print/WhatsApp smoke checks.
3. Explicit owner permission for read-only production schema and hosting inventory; identify exact production origin, current revision, compatible authentication provisioning and migration delta. Never merge the QA branch wholesale or replay the full schema blindly.
4. Prepare actual release candidate from approved main baseline and rerun required checks. Dry-run is deliberately non-deployable.
5. Inventory devices, drain/export pending operations, verify backups, approve cutover and old-client fence activation separately. See R8-DEVICE-CUTOVER.md.
6. Go/no-go after reconciliation; no deploy until explicit approval. Rollback must preserve post-cutover writes.

No customer data used. No production access, mutation, deployment or merge. Deferred features remain deferred.
