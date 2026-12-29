import assert from 'node:assert/strict';
import test from 'node:test';
import {loader} from './helpers/load-ts.mjs';
test('directory total distinguishes a successful zero from denied, malformed or failed summary data',()=>{
 const {readStaffTotal}=loader({stubs:{'./client':{}}})('src/services/api/dashboard-panels');
 const panel=(ok,data)=>({panels:{staff:{name:'staff',ok,data}}});
 for(const total of [0,5]) assert.equal(readStaffTotal(panel(true,{total,active:1})),total);
 for(const payload of [null,{},panel(false,{total:5}),panel(true,null),panel(true,{active:4}),panel(true,{total:-1}),panel(true,{total:'5'})]) assert.throws(()=>readStaffTotal(payload));
});
