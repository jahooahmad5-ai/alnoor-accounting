'use strict';
// ALN-005: exercise the exact production identity resolver with fake state and HTTP.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'cloud.js'), 'utf8');
const body = src.split('  async function syncRepIdentity() {')[1].split('  async function sync(manual) {')[0];
const build = new Function('st', 'linked', 'http', 'localStorage',
  'async function syncRepIdentity() {' + body + '\nreturn syncRepIdentity;');
const uid = 'rep-uid', company = 'qa-company';
const approved = {user_id: uid, name: 'QA Rep', approved: true};
function scenario(name, options) {
  return {name, fn: async () => {
    const {rows = [], initial = 'old device name', owner = false, coll = null,
      change = false, expected, fail = false, changed, expectedQueries = 1} = options;
    let value = initial, queries = 0;
    const st = {company, owner, session:{uid, email:'qa-rep@example.com'}, coll};
    const run = build(st, () => true, async p => {
      queries++;
      assert.ok(p.includes('user_id=eq.' + uid));
      assert.ok(p.includes('company_id=eq.' + company));
      assert.ok(p.includes('approved=eq.true'));
      if (change) st.company = 'another-company';
      return rows;
    }, {getItem: () => value, setItem: (k,v) => {assert.equal(k,'daftar_rep_name'); value=v;}});
    if (fail) await assert.rejects(run);
    else assert.equal(await run(), changed);
    assert.equal(value, expected);
    assert.equal(queries, expectedQueries);
  }};
}
const tests = [
  scenario('ALN-005 corrects a stale POS label', {rows:[approved], expected:'QA Rep', changed:true}),
  scenario('ALN-005 is idempotent', {rows:[approved], initial:'QA Rep', expected:'QA Rep', changed:false}),
  scenario('ALN-005 ignores other users', {rows:[{user_id:'other',name:'other box',approved:true},approved],expected:'QA Rep',changed:true}),
  scenario('ALN-005 legacy email identity', {expected:'qa-rep@example.com',changed:true}),
  scenario('ALN-005 collector identity', {coll:{name:'Collector'},expected:'Collector',changed:true,expectedQueries:0}),
  scenario('ALN-005 never changes owner label', {owner:true,expected:'old device name',changed:false,expectedQueries:0}),
  scenario('ALN-005 rejects changed company', {rows:[approved],change:true,expected:'old device name',fail:true}),
  scenario('ALN-005 rejects blank approved name', {rows:[{...approved,name:' '}],expected:'old device name',fail:true}),
  scenario('ALN-005 rejects duplicate identity', {rows:[approved,approved],expected:'old device name',fail:true})
];
module.exports = tests;
if (require.main === module) (async () => {
  for (const t of tests) {await t.fn(); console.log('PASS',t.name);}
})().catch(e => {console.error(e);process.exitCode=1;});
