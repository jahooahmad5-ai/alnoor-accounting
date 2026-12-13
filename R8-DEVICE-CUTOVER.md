# R8 — coordinated device cutover (checklist, not authorization)
 
## Current evidence
- Candidate QA commit 86fbbb6a0b71e64be6c049f2130fe0e418a936da: 209/209 browser checks and database CI passed.
- Synthetic PostgreSQL upgrade and actual dump/restore: run 49075807502, all six checks passed. Old clients can still write directly, bypassing versioned RPC. Do not mix clients during live cutover.
- R8 independent authenticated QA, two physical devices, print and WhatsApp: pending.
- No production access, deployment or device changes authorized by this checklist.

## Coordinator and device register
Owner chooses pilot store, agreed maintenance window and operator for each device. Count every browser profile, installed PWA, manager, representative, collector and shared terminal. A device is not ready merely because the manager's device is ready. Track only internal device labels; no passwords or customer data in GitHub.

| Device | Role | Existing version | Pending uploads | Conflict/recovery clear | Last sync verified | Local rescue secured | New version verified | Owner sign-off |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| QA phone A | Manager | pending | pending | pending | pending | pending | pending | pending |
| QA phone B | Representative | pending | pending | pending | pending | pending | pending | pending |
| Pilot devices | enumerate before cutover | pending | pending | pending | pending | pending | pending | pending |

## Before any live cutover
1. Finish independent QA and physical device checks, then obtain explicit production authorization and exact production candidate approval. Rehearse production schema delta on synthetic data; confirm restore and compatibility. Do not copy QA config to production.
2. Agree a maintenance window. Ask every operator to finish current transaction, stop creating/editing documents and connect to internet. Do not sign out, uninstall or clear browser data.
3. On every device use “مزامنة الآن”. Confirm no pending upload, no sync error, no unresolved conflict/recovery. Compare latest document IDs/numbers and cash/customer balances with manager view; screenshot status without private data or credentials. If pending cannot drain, preserve it with the available pending export/rescue path; never treat exported-but-unreconciled work as zero pending.
4. Manager exports a full backup from settings, verifies readable restore on an isolated environment; rep projection is not a full accounting backup. Obtain a verified protected server backup and baseline counts/balances. Keep local rescue copies secure outside GitHub.
5. Any absent or offline device, unresolved conflict, nonzero pending queue, failed backup, incompatible client or unreviewed deployment setting = STOP. Require an effective write fence for old clients, rehearsed with actual pending offline work; human coordination alone cannot guarantee exclusion. No gate currently activated.

## During authorized cutover only
6. Stop writes in pilot scope. Apply reviewed schema delta first, then publish compatible production assets with distinct cache identity. Never enable deferred period features or change financial history. Verify production target and build identity.
7. Update each listed device, verify actual served build and active service worker, reopen without deleting local storage, sync and confirm counts/balances. No old clients may resume. Verify manager and rep each can write one authorized pilot test document exactly once and reconcile stock/cash; use synthetic QA for testing, not fake transactions in actual customer accounts.
8. Resume normal operations only after coordinator and owner sign-off. If any older device returns, do not allow stale writes; preserve and reconcile its pending operations under the tested procedure.

## Failure / rollback
Stop writes; preserve pending data, record exact error and latest successful document. Keep backups before and after the update. Never blindly restore pre-update data over newer financial records. Revert frontend only if proven compatible with current schema and pending data, otherwise hold writes and review recovery. Do not erase audit history. Obtain fresh owner approval for recovery changes.

Status: checklist prepared. Device readiness not yet measured. Production not approved or touched. 
