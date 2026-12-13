# R8 production schema inventory — 2026-12-13
Read-only catalog comparison, authorized preflight. Both queries were inside BEGIN READ ONLY / ROLLBACK. No business rows, auth users, company records, or secrets queried. Production project celjgwkqdyohlgndzwlz; QA uyyrbeyqbasxtctedgvd. No production changes.

## Measured difference
| Object | Production | QA | Missing | Changed shared definitions |
|---|---:|---:|---:|---:|
| Tables | 9 | 12 | 3 | 0 (column types/defaults/nullability and RLS flag) |
| Functions (non-extension, public/internal) | 22 | 43 | 21 | 9 |
| Policies | 21 | 24 | 3 | 2 |
| Triggers (non-internal) | 4 | 12 | 8 | 0 |
| Indexes | 11 | 19 | 8 | 0 |

Shared table constraints identical by definition; seven additional constraints belong to missing tables. All nine shared table ACLs and all 22 shared function ACLs differ in representation/permissions. Do not copy QA grants wholesale. In particular production retains some anonymous non-DML table privileges and PUBLIC function execution; verify effective least privilege in rehearsal, do not infer an exploitable REST endpoint from catalog ACL alone.

Missing tables: record_audit, company_periods, company_write_controls.
Changed functions: jnum, touch_record, touch_collector, pending_pos, company_active, pending_rejects, rep_can_write, can_read, take_no.
Changed policies: pos_requests.pos_req_delete, pos_requests.pos_req_insert.
Missing triggers: records_audit, records_identity, records_cost_posting, records_period_guard, records_price_review, records_fx_settlement, aln013_guard_shared_seq, aln008_guard_rep_document_refs.
Missing indexes: record_audit_pkey, company_periods_pkey, records_fx_source_idx, records_sync_cursor_idx, record_audit_company_idx, records_return_source_idx, company_write_controls_pkey, records_voucher_invoice_idx.
Missing functions: guard_cost_posting, guard_price_review, guard_fx_settlement, guard_record_identity, audit_financial_record, guard_accounting_period, private_sales_name, pick_json, check_rep_price, alnoor_internal.aln013_guard_shared_seq, alnoor_internal.guard_rep_document_refs, sales_privacy_mode, alnoor_internal.pos_slot_available, check_accounting_period, set_price_review, set_sales_privacy, close_accounting_period, save_records_if_current, save_documents_if_current, sales_private_page, save_document_if_current.

## Prepare a reviewed delta, not a full schema replay
1. Compare exact current production definitions and privileges against the pinned R8 source and existing isolated rehearsal. Select required schema support and additive indexes, audit/identity guard, privacy controls and projection functions; preserve existing subscription, identity, data and settings. Existing optional capability foundations require explicit dependency review; no historical cost backfill or activation of period close/price review/FX settings.
2. Apply ALN007/008/013 and ALN015 document, document-batch, record-batch migrations in tested dependency order only after backup, owner approval and final rehearsal. Review grants and RLS individually. New versioned write gate remains inactive on hosted QA and production; isolated PostgreSQL rehearsal passed. Separate approval and cutover required.
3. Enable privacy per pilot company by its authorized owner, verify clean rep profiles and unique names; do not change all companies globally. Confirm email production setting is not inspected/changed; safe provisioning must be reviewed separately.
4. Production origin/hosting not verified: main has no wrangler.jsonc, README references GitHub Pages but may be outdated. Do not assume its current deployment destination. Need authoritative current origin/host settings before creating runnable production bundle. The existing dry-run bundle remains locked to .invalid.
5. Test exact delta on synthetic copy with production-equivalent metadata/grants; check unchanged data fingerprint and functional acceptance. Backup/restore, device queue export/drain, explicit go/no-go precede any live change.

Status: catalog inventory complete, migration delta not yet approved or executed, actual production build not yet deployable. See R8-RELEASE-DECISION.md and R8-DEVICE-CUTOVER.md.
