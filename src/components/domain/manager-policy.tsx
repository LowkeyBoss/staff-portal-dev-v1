'use client';
import {useEffect,useState} from 'react';
import {IS_PRODUCTION} from '@/config/app.config';
import {mockManagerPolicy} from '@/services/mock/manager-policy';
import {loadManagerPolicy as externalPolicy,type ManagerPolicy} from '@/services/api/permissions';
import {assignmentRestriction} from "@/lib/server-policy";
import {ROLE_META} from '@/lib/permissions';
import type {Role} from '@/lib/types';
import {Button} from '@/components/ui/button';
import {Card} from '@/components/ui/card';

const loadManagerPolicy=IS_PRODUCTION?externalPolicy:mockManagerPolicy;
export function ManagerPolicyPanel(){
  const [policy,setPolicy]=useState<ManagerPolicy|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [scope,setScope]=useState<'rank'|'user'>('rank'),[rank,setRank]=useState<Role>('admin'),[staff,setStaff]=useState('');
  const refresh=async()=>{setBusy(true);try{setPolicy(await loadManagerPolicy());setError('')}catch(e){setPolicy(null);setError(String(e))}finally{setBusy(false)}};
  useEffect(()=>{let active=true;loadManagerPolicy().then(p=>{if(active)setPolicy(p)}).catch(e=>{if(active)setError(String(e))});return()=>{active=false}},[]);
  const member=policy?.members.find(m=>m.id===staff),target=scope==='rank'?rank:staff,role=scope==='rank'?rank:member?.role;
  const name=(id:string)=>policy?.members.find(m=>m.id===id)?.displayName??id;
  const set=async(permission:string,effect:string,id?:string)=>{
    if(!policy||!target||busy)return;
    if(scope==='rank'&&permission==='manage:staff_termination'&&effect!=='inherit'&&!window.confirm('Apply to all Admins and clear their individual exceptions?'))return;
    setBusy(true);setError('');try{setPolicy(await loadManagerPolicy({method:effect==='inherit'?'DELETE':'PUT',headers:{'If-Match':policy.revision},body:JSON.stringify(effect==='inherit'?{id}:{scope,target,permission,effect})}))}
    catch(e){setError(`${String(e)} Refresh the policy before retrying.`);setPolicy(null)}finally{setBusy(false)}
  };
  return <div className="space-y-5"><Card><h2>Staff access policy</h2><p>Owner access cannot be removed. Only the Owner may terminate an Admin or archive or delete a changelog. Admin termination grants apply only to lower ranks.</p><Button disabled={busy} onClick={refresh}>Refresh policy</Button>{error&&<p role="alert">{error}</p>}
  {policy&&<><label>Scope <select value={scope} onChange={e=>setScope(e.target.value as typeof scope)}><option value="rank">Rank</option><option value="user">Individual</option></select></label>{scope==='rank'?<label>Rank <select value={rank} onChange={e=>setRank(e.target.value as Role)}>{policy.ranks.map(r=><option key={r} value={r}>{ROLE_META[r].label}</option>)}</select></label>:<label>Staff member <select value={staff} onChange={e=>setStaff(e.target.value)}><option value="">Select staff</option>{policy.members.map(m=><option key={m.id} value={m.id}>{m.displayName} · {ROLE_META[m.role].label}</option>)}</select></label>}
  <p>Admins currently authorized to terminate lower staff: {policy.members.filter(m=>m.role==='admin'&&m.effective.includes('manage:staff_termination')).map(m=>m.displayName).join(', ')||'None'}</p></>}</Card>
  {policy&&role&&policy.catalog.map(group=><Card key={group.id}><h3>{group.label}</h3>{group.items.map(p=>{const keys=policy.aliases[p.id]??[p.id];const override=policy.overrides.filter(o=>o.target===target&&o.scope===scope&&keys.includes(o.permission)).sort((a,b)=>Number(b.effect==='deny')-Number(a.effect==='deny'))[0];const inherited=(scope==='rank'?policy.baseline:policy.effectiveByRank)[role].includes(p.id);const reason=scope==='user' && member && (member.status!=='active'||member.pending) ? 'Grants require an active member who has completed first login.' : assignmentRestriction(role,scope,p.id,'allow');const granted=(scope==='rank'?policy.effectiveByRank[role]:member?.effective)?.includes(p.id);return <div className="border-b border-border py-3" key={p.id}><label>{p.id} <select disabled={busy||role==='owner'||policy.ownerOnly.includes(p.id)||(policy.adminOnly.includes(p.id)&&role!=='admin')} value={override?.effect??'inherit'} onChange={e=>void set(p.id,e.target.value,override?.id)}><option value="inherit">Inherit</option><option value="allow" disabled={!!reason}>Grant</option><option value="deny">Revoke</option></select></label>{reason&&<p>{reason}</p>}<p>Inherited: {inherited?'allowed':'denied'} · Effective: {granted?'allowed':'denied'}{override&&` · ${name(override.updatedBy??'Unknown issuer')} · ${new Date(override.updatedAt).toLocaleString()}`}</p></div>})}</Card>)}
  {policy&&<Card><h3>Latest policy changes</h3>{policy.history.map(h=><p key={h.id}>{new Date(h.createdAt).toLocaleString()} · {name(h.actorId)} · {h.action} · {name(h.entityId)} · {String(h.metadata.permission??'')} {String(h.metadata.effect??'')}</p>)}</Card>}</div>;
}
