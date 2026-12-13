# Commercial cutover R8.6.3 — HOLD
Baseline main 274fb8f1a8fe62e1f83f06a2afab15c17ce22018 (7.62); reviewed QA deployment dda362aa516dc94641792f5521de0591020f6092 (7.71), CI 49145685019: 260/260 browser checks plus database and accounting regressions. 215 commits ahead, main untouched. QA Worker deployment 7c49b1cf confirmed by owner screenshot. Synthetic QA sales 38/8/9 each present once, previous 43 invoice payloads unchanged; QA snapshot 3 contains 99 business records, exact equality with committed ledger, 46 invoices, 32 accounts, 7 items, 13 vouchers and settings. Snapshot excludes seq as designed. Snapshot 3 has not actually been restored. Owner reports normal daily use and previous-window navigation explains apparent old banner; physical new-version offline reopen and actual commercial upgrade still need explicit evidence.
 
## 1. Packaging
Separate rehearsal branch, explicit Wrangler build refusal. Run only local synthetic package with .invalid origin/API and fake publishable key, then delete temporary output. Do not copy QA settings or unfinished MFA. No deployable production package yet; production origin and schema have not been independently inventoried. Existing legacy dryrun script incompatible with new manifest worker; use new script. CI must pass before next stage.
 
## 2. Protect customer data
No access to production or customer data. Before authorized production work owner must secure encrypted off-device full manager backup, server backup with tested restoration, and enumerate every device/browser/PWA. Confirm zero pending/conflicts or preserve and reconcile all unsynced operations. Do not use the test database snapshot as production backup. No passwords/data in GitHub.
 
## 3. Upgrade rehearsal
On disposable synthetic legacy data: use exact 7.62 baseline and the candidate runtime; apply only reviewed migration delta; rehearse interrupted deployment, old offline queue, current write and conflicting stale write, old-client fence, restore generation, retained newer writes. Actual previous rehearsal and QA tests do not establish production compatibility. Need schema inventory (explicit read-only authorization) before choosing exact migrations; do not replay supabase.sql on production.
 
## 4. Rollback
Preserve pre- and post-cutover backups and pending documents. Frontend rollback only if compatible with current server and known sealed bundle; 7.62 is not certified compatible with new schema/fence. If incompatible, stop affected writes and use tested recovery; never restore old database over new transactions. Need actual commercial A→B→A rehearsal with synthetic records; QA Chromium asset fixture alone insufficient.
 
Release STOP on any lost/duplicate document, balance mismatch, isolation failure, unverified backup, pending device, unsafe legacy write or unapproved production destination. No merge, production deployment, or migration approved.

## Packaging result and browser rehearsal
Commercial packaging run 49155688862 succeeded: 53 verified manifest paths, 21 bootstrap scripts, fake origin/API, temporary output deleted. Added actual legacy git baseline 7.62 browser → failed new worker installation → 7.71 on same isolated origin, with offline local ledger, account rollups/stock/totals, exact update checkpoint and new offline invoice. This does not test real cloud or production schema, and is pending until CI reports results. The rehearsal branch has deployment disabled; no live changes.

## Browser run 49156064763
PASS 1–3 on actual legacy 7.62: offline reload, failed verified worker install preserves old ledger, successful upgrade preserves financial metrics and exact rescue. First 7.71 offline reload and durable save passed before line 96; second reload timed out waiting for the browser load event. PASS 4 not certified. New navigation checks require DOMContentLoaded, new document time origin, actual full boot, controlling worker, offline state, and unchanged original/new ledger assertions, with request and error diagnostics. No accounting or deployed code changed. Pending rerun.

## Browser run 49156383621
PASS 1–3 repeated, first 7.71 offline navigation completed. Second reload aborted calc.js and root navigation and timed out; no pageerror. Root cause not yet proven. The test had treated Cloud and route booted as full script readiness even though calc.js is loaded last by Store.start. Require Calc and complete document state before saving and reopening, leave loopback requests unintercepted (non-loopback DNS blocked and external routing denied), and require both reload and closed-tab reopening with exact new financial metrics. No app/runtime changes. PASS 4 remains pending.

## Browser run 49156568372
PASS 1–4, including reload and closed-tab reopening after new offline sale. No runtime fix was needed: the full-bootstrap wait and loopback routing correction fixed the test. Added sealed A→B→A real app rollback rehearsal using synthetic B version of same runtime; preserve post-A sale and B sale, exact checkpoints and balances/stock. It does not certify downgrade to 7.62 or cloud schema rollback. CI pending. Production remains HOLD.

## Browser run 49156775619
Packaging and PASS 1–3 repeated; the first offline reload passed. The second offline reload intermittently timed out with no request or JS error observed, before rollback executed. Prior PASS 4 (49156568372) is real but not yet reliably reproducible. Changed test navigation driver to real document-initiated location.reload with bounded new-document and full-boot checks, explicit offline/controller checks, exact durable ledger equality, and CDP lifecycle diagnostics. No retries or fallback masking a failure. No runtime change or commercial approval. The B rollback remains unexecuted pending CI.

## Independent database rehearsal
Added separate isolated PostgreSQL 16 CI workflow using exact 7.62 baseline, synthetic two-tenant ledger and real pg_dump/pg_restore. Tests core row and revision equality across migration, R8.3/R8.4 protection, legacy write rejection, new invoice retry, verified snapshot and post-upgrade dump recovery including protection tables, idempotent verified restore and stale generation refusal. Original baseline remains untouched. Not a production migration script, actual hosted production schema unknown; CI result pending.

## Database result 49157600531 and browser diagnosis 49157463066
All eight disposable PostgreSQL checkpoints passed, including actual post-upgrade pg_dump/pg_restore and exact comparison of protected tables, stale generation and legacy rejection. Production schema remains uninspected. CDP evidence shows the second offline reload actually committed a new document and fully booted 7.71; failure was navigator.onLine true after earlier diagnostic CDP session detach, not an observed loss of accounting data. Browser network emulation is reapplied before each reload and loopback HTTP is physically denied at server while offline; uncached probe must fail, controller and full boot must pass, exact durable ledger assertion retained. No runtime change, no retry masking. A/B/A rollback still pending.
