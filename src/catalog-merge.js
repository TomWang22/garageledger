// Merge only canonical IDs that have already been explicitly mapped. Missing is not zero.
const fields=['class','max_stars','stock_stats','max_stats','evo_supported','star_profiles','no_eip_stats','epic_effects','rank_effects','upgrade_costs','upgrade_costs_complete','evo_parts'];
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const canonical=x=>Array.isArray(x)?x.map(canonical):object(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const allowed=k=>!['__proto__','constructor','prototype'].includes(k);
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
 // Never combine an independently asserted completeness flag with a conflicting schedule.
 if(!(provenance.upgrade_costs??[]).some(s=>(provenance.upgrade_costs_complete??[]).includes(s))||!Array.isArray(raw.upgrade_costs)||conflicts.some(c=>c.path==='upgrade_costs'||c.path==='upgrade_costs_complete'))raw.upgrade_costs_complete=false;
 // Conflicting identity or profile/effect data must not be used for automatic calculations.
 const calculationBlocked=conflicts.some(c=>/^(class|max_stars|stock_stats|max_stats|star_profiles|epic_effects|no_eip_stats)(\.|$)/.test(c.path));
 // A validation flag may not come from a different provider than the gain itself.
 for(const [a,e] of Object.entries(raw.epic_effects??{})){if(!object(e))continue;for(const k of ['stat','rank']){const gain=provenance[`epic_effects.${a}.${k}_gain`]??[],validated=provenance[`epic_effects.${a}.${k}_validated`]??[];if(!gain.some(s=>validated.includes(s)))e[`${k}_validated`]=false;}}
 const single=sources.length===1;
 return {car_id:id,name:group[0].name??group[0].raw?.name??id,release_id:single?sources[0].release_id:JSON.stringify(sources.map(s=>[s.provider,s.release_id])),provider:single?sources[0].provider:'merged',version:single?(sources[0].version??group[0].version??null):'multi-source',...Object.fromEntries(fields.slice(0,5).map(f=>[f,raw[f]])),raw:{...raw,source_releases:sources,field_provenance:provenance,conflicts,calculation_blocked:calculationBlocked}};
 });
}
