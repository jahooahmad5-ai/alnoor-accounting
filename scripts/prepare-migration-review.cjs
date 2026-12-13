'use strict';
// Produce a review-only migration document, with a mandatory hard refusal.
// Do not use the rehearsal file in production or remove its guard.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const input=fs.readFileSync(path.join(root,'db/rehearsal/r863-reviewed-delta.sql'),'utf8');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const boundary='\n-- Existing tables: only missing indexes, changed functions/policy.\n';
assert.equal(input.split(boundary).length,2);
assert.match(input.slice(0,input.indexOf(boundary)),/REHEARSAL ONLY: migration prohibited/);
const body=boundary+input.split(boundary)[1];
assert.ok(body.trimEnd().endsWith('commit;'));
const draft="-- COMMERCIAL MIGRATION REVIEW ONLY. NOT EXECUTABLE.\\n-- Target inventory: alnoor-accounting / celjgwkqdyohlgndzwlz.\\n-- Requires current catalog match, compatible recovery package, fresh backup, write freeze and distinct owner approval.\\nbegin;\\nset local lock_timeout='3s';\\nset local statement_timeout='60s';\\ndo $$ begin raise exception 'HOLD: production migration not authorized'; end $$;\\n".replaceAll('\\n','\n')+body;
assert.equal(draft.slice(draft.indexOf(boundary)),body);
const out=path.join(root,'commercial-migration-review');
assert.ok(!fs.existsSync(out));
fs.mkdirSync(out);
fs.writeFileSync(path.join(out,'review-only.sql'),draft);
fs.copyFileSync(path.join(root,'db/rehearsal/commercial-catalog-preflight.sql'),path.join(out,'catalog-preflight.sql'));
fs.writeFileSync(path.join(out,'evidence.json'),JSON.stringify({authorization:'HOLD; NOT EXECUTABLE',reviewedSourceSHA256:sha(input),exactBodySHA256:sha(body),draftSHA256:sha(draft),target:'celjgwkqdyohlgndzwlz',remaining:'Live catalog match and independently authorized final execution guard. Never use review-only.sql against live database.'},null,2));
console.log('PASS migration review body identical to tested delta; hard refusal retained; SHA256 '+sha(body));
