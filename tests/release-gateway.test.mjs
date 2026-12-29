import test from 'node:test';
import assert from 'node:assert/strict';
import {loader} from './helpers/load-ts.mjs';
const portal='https://staff-portal-dev-v1.vercel.app';
function apply(env,url){
 const stubs={'next/server':{NextResponse:{rewrite:(target,init)=>({target,init}),json:(_,init)=>({status:init.status}),next:()=>({next:true})}},'@/config/app.config':{IS_PRODUCTION:true}};
 return loader({env:{VERCEL_ENV:env},stubs})('src/middleware').middleware({nextUrl:new URL(url)});
}
test('production API rewrite pins upstream and preserves the path/query without caching',()=>{
 const r=apply('production',portal+'/api/auth/session?target=https://example.invalid');
 assert.equal(r.target.origin,'https://pride-portal-backend-v1-eta.vercel.app');assert.equal(r.target.pathname,'/api/auth/session');assert.equal(r.target.search,'?target=https://example.invalid');assert.match(r.init.headers['Cache-Control'],/no-store/);
});
test('preview or unexpected frontend hosts cannot forward credentials; page requests still pass',()=>{
 assert.equal(apply('preview',portal+'/api/auth/session').status,503);assert.equal(apply('production','https://example.invalid/api/auth/session').status,503);assert.deepEqual(apply('production',portal+'/dashboard'),{next:true});
});
