import type { ManagerPolicy } from '../api/permissions';
import {BASELINE_PERMISSIONS,OWNER_ONLY,RANKS,TERMINATION,computeEffectivePermissions,frontendPermissionCatalog,permissionGroup} from '@/lib/server-policy';
import {mockPermissionsService} from './governance';
import {requireDemoPermission,demoActor} from './security';
import {getState} from './store';

/** Development fixture only. The external server independently resolves production decisions. */
export async function mockManagerPolicy(init?:RequestInit):Promise<ManagerPolicy>{
  requireDemoPermission('manage:permissions');
  const state=getState();
  const revision=()=>state.audit.find(e=>e.action==='permission.override_changed')?.id??'initial';
  if(init){
    if(new Headers(init.headers).get('If-Match')!==revision()) throw new Error('Permissions changed. Refresh before editing.');
    const body=JSON.parse(String(init.body));
    if(init.method==='PUT')await mockPermissionsService.setOverride(body,demoActor().id);
    else if(init.method==='DELETE')await mockPermissionsService.removeOverride(body.id,demoActor().id);
    else throw new Error('Unsupported policy operation.');
  }
  const overrides=state.overrides.filter(o=>o.permission!==TERMINATION||o.effect==='deny'||o.permissionGrantedAt);
  const resolve=(rank:typeof RANKS[number],id?:string)=>[...computeEffectivePermissions(rank,overrides.filter(o=>o.target===(o.scope==='rank'?rank:id)))];
  return {revision:revision(),ranks:[...RANKS],catalog:frontendPermissionCatalog(),ownerOnly:[...OWNER_ONLY],adminOnly:[TERMINATION],overrides,
    aliases:Object.fromEntries(BASELINE_PERMISSIONS.owner.map(k=>[k,permissionGroup(k)])),baseline:BASELINE_PERMISSIONS,
    effectiveByRank:Object.fromEntries(RANKS.map(r=>[r,resolve(r)])) as ManagerPolicy['effectiveByRank'],
    members:state.staff.map(s=>({id:s.id,displayName:s.displayName,role:s.role,status:s.account.status,pending:s.account.mustChangePassword,assigned:resolve(s.role,s.id),effective:s.account.status==='active'&&!s.account.mustChangePassword?resolve(s.role,s.id):[]})),
    history:state.audit.filter(e=>e.action==='permission.override_changed').map(e=>({id:e.id,action:e.summary,actorId:e.actorId??'',entityId:e.targetId??'',createdAt:e.at,metadata:{}}))};
}
