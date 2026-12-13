# R8 basic release — evidence and hold points
Status: HOLD production deployment; synthetic preflight passed. No new feature work required for the currently scoped preflight.

## Verified
- Approved QA app: 86fbbb6a0b71e64be6c049f2130fe0e418a936da. Actual browser suite 209/209 at run 49073256418.
- Sealed dry-run build: 48 allowlisted assets; 7 configuration/origin guard checks and simulated offline/cache upgrade passed at run 49080603527. Placeholder .invalid origin deliberately prevents deployment. This is not a deployable production artifact.
- Legacy queue browser rehearsal: 2/2 at run 49080603478. New offline document survives simulated legacy metadata upgrade and syncs once; old edit without a known version remains pending and cannot overwrite server state. Mock cloud, not a physical upgrade.
- Isolated PostgreSQL rehearsal run 49080603471, job 150974516743: 10/10 checkpoints. Legacy backup/restore and migration preserve rows and revisions; new write, stale conflict, retry, tenant isolation, postwrite restore; direct authenticated insert/update/delete rejected after proposed write fence; authorized versioned save/soft-delete/representative sale succeed.
- Fence tested on disposable recovered PostgreSQL only. Not activated on hosted QA or production. Without it legacy direct writes bypass revision control. No production schema or settings inspected or changed.
- Independent manager browser acceptance reported passed; representative acceptance remains to be confirmed after temporary QA email-confirmation change.

## Remaining release gates (not a new feature backlog)
1. Obtain representative acceptance report; restore QA email-confirmation setting after test, rotate temporary QA credentials. Do not copy QA authentication settings to production.
2. Real two-device offline/reconnect and physical print/WhatsApp smoke checks.
3. Explicit owner permission for read-only production schema and hosting inventory; identify exact production origin, current revision, compatible authentication provisioning and migration delta. Never merge the QA branch wholesale or replay the full schema blindly.
4. Prepare actual release candidate from approved main baseline and rerun required checks. Dry-run is deliberately non-deployable.
5. Inventory devices, drain/export pending operations, verify backups, approve cutover and old-client fence activation separately. See R8-DEVICE-CUTOVER.md.
6. Go/no-go after reconciliation; no deploy until explicit approval. Rollback must preserve post-cutover writes.

No customer data used. No production access, mutation, deployment or merge. Deferred features remain deferred.
