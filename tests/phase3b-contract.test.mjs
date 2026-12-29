import test from 'node:test';
import assert from 'node:assert/strict';
import {loader} from './helpers/load-ts.mjs';
const load=loader();
const policy=load('src/lib/permissions.ts');
const backend=load('src/lib/server-policy.ts');
const {canonicalDate,displayDate,dayKey}=load('src/lib/dates.ts');
const {formatDate,setDateFormatPreference,dateInputValue}=load('src/lib/utils.ts');
test('five rank fixture baselines match the server; admin termination has explicit provenance and a rank ceiling',()=>{
 for(const role of backend.RANKS){
  const user={id:'selected',role};
  for(const key of backend.PERMISSION_CATALOG)assert.equal(policy.evaluatePermission(user,key,[]),backend.BASELINE_PERMISSIONS[role].includes(key));
  const grant={scope:'user',target:'selected',permission:backend.TERMINATION,effect:'allow'};
  assert.equal(policy.evaluatePermission(user,backend.TERMINATION,[grant]),role==='owner');
  assert.equal(policy.evaluatePermission(user,backend.TERMINATION,[{...grant,permissionGrantedAt:'2026-01-02T00:00:00Z'}]),['admin','owner'].includes(role));
  assert.equal(policy.evaluatePermission(user,'delete:changelog',[{...grant,permission:'delete:changelog'}]),role==='owner');
 }
});
test('formatting a leap birthday never changes storage, canonical parsing or the native date input in any zone',()=>{
 const birthday='02-29-2000';
 for(const fmt of ['DD-MM-YYYY','YYYY-MM-DD','MM-DD-YYYY']){setDateFormatPreference(fmt);assert.equal(formatDate(birthday),displayDate(birthday,fmt));assert.equal(canonicalDate(formatDate(birthday),fmt),birthday);
 for(const tz of ['Pacific/Kiritimati','America/Tijuana','UTC'])assert.equal(dateInputValue(birthday,tz),dayKey(birthday));}
 assert.equal(canonicalDate('02-29-1900'),null);assert.equal(canonicalDate('04-31-2026'),null);
});
test('external audit adapter traverses every cursor, maps server time and fails on repeated cursors',async()=>{
 let calls=0;const row=id=>({id,action:'settings.updated',createdAt:'2026-12-01T01:30:00.000Z',severity:'low',actorId:'actor'});
 const service=loader({stubs:{'./permissions':{governanceRequest:async url=>{calls++;return url.includes('cursor=next')?{items:[row('b')],nextCursor:null}:{items:[row('a')],nextCursor:'next'}}}}})('src/services/api/audit.ts').apiAuditService;
 const rows=await service.list();assert.equal(calls,2);assert.deepEqual(rows.map(e=>e.id),['a','b']);assert.equal(rows[0].at,row('a').createdAt);assert.equal(rows[0].detail,null);
 const invalid=loader({stubs:{'./permissions':{governanceRequest:async()=>({items:[],nextCursor:'next'})}}})('src/services/api/audit.ts').apiAuditService;
 await assert.rejects(invalid.list(),/continuation/);
});
