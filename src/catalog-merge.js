// Merge only canonical IDs that have already been explicitly mapped. Missing is not zero.
import {reconcileSchedules} from './blueprint-schedule.js';

// rank_stages (api_rank rk) must merge alongside rank_effects/rank_reference (pr).
// Omitting it drops regular-stage rank rows even when the a9garage-rank adapter emits them.
const fields=['class','max_stars','stock_stats','max_stats','evo_supported','star_profiles','no_eip_stats','epic_effects','rank_effects','rank_reference','rank_stages','upgrade_costs','upgrade_costs_complete','evo_parts'];
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const canonical=x=>Array.isArray(x)?x.map(canonical):object(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const allowed=k=>!['__proto__','constructor','prototype'].includes(k);

// Unlike scalar fields, BP observations must be reconciled by transition, not by comparing
// normalized unlock/total/conflict objects. Preserve older published adapter payloads too.
function mergeBlueprintSchedule(group, maxStars) {
 const inputs = {}, releaseIds = [];
 for (const row of [...group].sort((a, b) => a.provider.localeCompare(b.provider))) {
   const data = row.raw ?? row;
   const raw = (row.blueprint_schedule ?? data.blueprint_schedule)?.raw;
   if (row.provider === 'asec') {
     const patterns = raw?.asec?.bp_patterns ?? data.raw_provider?.bp_patterns;
     if (patterns == null) continue;
     inputs.asec = {bp_patterns: patterns};
   } else if (['a9', 'a9garage', 'a9garage-lite', 'a9garage-details'].includes(row.provider)) {
     const values = {
       bp_string: raw?.a9?.bp_string ?? data.raw_lite?.bp_string,
       bp_total: raw?.a9?.bp_total ?? data.raw_lite?.bp_total,
       bp_patterns: raw?.a9?.bp_patterns ?? data.raw_provider?.bp_patterns,
     };
     const entries = Object.entries(values).filter(([, value]) => value != null);
     if (!entries.length) continue;
     const a9 = inputs.a9 ??= {};
     for (const [field, value] of entries) {
       if (a9[field] === undefined) a9[field] = value;
       else if (!equal(a9[field], value)) {
         const alternates = a9.alternates ??= {};
         (alternates[`${row.provider}:${row.release_id}`] ??= {})[field] = value;
       }
     }
   } else continue;
   releaseIds.push(String(row.release_id));
 }
 if (!releaseIds.length) return null;
 const schedule = reconcileSchedules({...inputs, maxStars});
 schedule.provenance.releaseIds = [...new Set(releaseIds)];
 return schedule;
}

export function mergeReferences(rows){
 const groups=new Map();for(const r of rows){if(typeof r.car_id!=='string'||!r.car_id||!r.provider||r.release_id==null)throw Error('Reference identity and release required');if(!groups.has(r.car_id))groups.set(r.car_id,[]);groups.get(r.car_id).push(r);}
 return [...groups].sort(([a],[b])=>a.localeCompare(b)).map(([id,group])=>{
 const seen=new Set();for(const r of group){if(seen.has(r.provider))throw Error('Select exactly one release per provider and car');seen.add(r.provider);}
 const sources=group.map(r=>({provider:r.provider,release_id:String(r.release_id),version:r.version??null,source_url:r.raw?.source_url??r.source_url??null})).sort((a,b)=>a.provider.localeCompare(b.provider));
 const provenance={},conflicts=[];
 function merge(items,path){const present=items.filter(x=>x.value!==null&&x.value!==undefined);if(!present.length)return null;
 if(present.every(x=>object(x.value))){const keys=new Set(present.flatMap(x=>Object.keys(x.value)));return Object.fromEntries([...keys].sort().filter(allowed).map(k=>[k,merge(present.map(x=>({...x,value:x.value[k]})),path+'.'+k)]));}
 provenance[path]=present.map(x=>x.source);if(present.every(x=>equal(x.value,present[0].value)))return structuredClone(present[0].value);
 conflicts.push({path,alternatives:present.map(x=>({source:x.source,value:x.value}))});return null;}
 const raw={};for(const f of fields)raw[f]=merge(group.map(r=>({source:r.provider+':'+r.release_id,value:r[f]??r.raw?.[f]})),f);
 const schedule=mergeBlueprintSchedule(group,raw.max_stars);
 if(schedule)raw.blueprint_schedule=schedule;
 // Never combine an independently asserted completeness flag with a conflicting schedule.
 if(!(provenance.upgrade_costs??[]).some(s=>(provenance.upgrade_costs_complete??[]).includes(s))||!Array.isArray(raw.upgrade_costs)||conflicts.some(c=>c.path==='upgrade_costs'||c.path==='upgrade_costs_complete'))raw.upgrade_costs_complete=false;
 // Conflicting identity or profile/effect data must not be used for automatic calculations.
 // cumulative_cost disagreements are accounting provenance only — never block configuration.
 const calculationBlocked=conflicts.some(c=>/^(class|max_stars|stock_stats|max_stats|star_profiles|epic_effects|no_eip_stats)(\.|$)/.test(c.path)&&!/\.cumulative_cost(\.|$)/.test(c.path));
 // A validation flag may not come from a different provider than the gain itself.
 for(const [a,e] of Object.entries(raw.epic_effects??{})){if(!object(e))continue;for(const k of ['stat','rank']){const gain=provenance[`epic_effects.${a}.${k}_gain`]??[],validated=provenance[`epic_effects.${a}.${k}_validated`]??[];if(!gain.some(s=>validated.includes(s)))e[`${k}_validated`]=false;}}
 const single=sources.length===1;
 return {car_id:id,name:group[0].name??group[0].raw?.name??id,release_id:single?sources[0].release_id:JSON.stringify(sources.map(s=>[s.provider,s.release_id])),provider:single?sources[0].provider:'merged',version:single?(sources[0].version??group[0].version??null):'multi-source',...Object.fromEntries(fields.slice(0,5).map(f=>[f,raw[f]])),raw:{...raw,source_releases:sources,field_provenance:provenance,conflicts,calculation_blocked:calculationBlocked}};
 });
}
