// All performance values use the existing workspace units (mph for speed).
export const attributes=['top_speed','acceleration','handling','nitro'];
const keys=attributes.map(x=>x==='top_speed'?'top_speed_mph':x);
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const int=x=>Number.isInteger(x)&&x>=0;
export function preview(car,reference,profile,missing={}){
 const result={stats:{rank:null,...Object.fromEntries(keys.map(k=>[k,null]))},issues:[],slots:null,source:'reference candidate',release:reference?.release_id??null};
 const fail=s=>{result.issues.push(s);return result};
 if(car.raw.evo||car.raw.oc)return fail('EVO/overclock requires separate observation');
 if(!int(profile)||profile>car.raw.star||reference?.max_stars!=null&&profile>reference.max_stars)return fail('Profile exceeds owned stars');
 if(!reference)return fail('Reference missing');
 if(!missing||typeof missing!=='object'||Array.isArray(missing)||Object.keys(missing).some(k=>!attributes.includes(k)))return fail('Invalid missing EIP fields');
 if(reference.raw?.calculation_blocked)return fail('Conflicting catalog fields require review');
 const p=profile===0?{stats:reference.stock_stats,epic:Object.fromEntries(attributes.map(k=>[k,0]))}:reference.raw?.star_profiles?.[profile];
 if(!p)return fail('Star profile unavailable');
 result.slots=p.epic??null;
 // A published final no-EIP endpoint is preferable to estimating individual gains.
 if(profile>0&&profile===reference.max_stars&&attributes.every(a=>int(p.epic?.[a])&&(missing[a]??0)===p.epic[a])&&attributes.some(a=>p.epic[a]>0)&&reference.raw?.no_eip_stats){
 const endpoint=reference.raw.no_eip_stats;for(const k of ['rank',...keys])result.stats[k]=finite(endpoint[k])&&endpoint[k]>0&&(k!=='rank'||Number.isInteger(endpoint[k]))?endpoint[k]:null;return result;
 }
 let rank=p.stats?.rank;let rankKnown=finite(rank);
 for(let i=0;i<attributes.length;i++){
  const a=attributes[i],k=keys[i],n=missing[a]??0,limit=p.epic?.[a],base=p.stats?.[k];
  if(!int(n)||n>0&&(!int(limit)||n>limit)){result.issues.push('Invalid missing count: '+a);rankKnown=false;continue;}
  if(!n){result.stats[k]=finite(base)?base:null;continue;}
  const effect=reference.raw?.epic_effects?.[a];
  if(effect?.stat_validated===true&&finite(effect.stat_gain)&&effect.stat_gain>=0&&finite(base))result.stats[k]=base-n*effect.stat_gain;else result.issues.push('Stat effect unavailable: '+a);
  if(effect?.rank_validated===true&&int(effect.rank_gain)&&rankKnown)rank-=n*effect.rank_gain;else rankKnown=false;
 }
 result.stats.rank=rankKnown&&Number.isInteger(rank)&&rank>0?rank:null;
 for(const k of keys)if(result.stats[k]!=null&&result.stats[k]<=0){result.stats[k]=null;result.issues.push("Invalid calculated value: "+k);}
 return result;
}
export function applyQuick(state,id,profile,missing){
 const next=structuredClone(state),c=next.cars.find(x=>x.active&&x.raw.carId===id);if(!c)throw Error('Car unavailable');
 const result=preview(c,next.catalog[id],profile,missing);
 if(result.stats&&Object.values(result.stats).every(x=>x===null)||c.raw.evo||c.raw.oc||!int(profile)||profile>c.raw.star||!next.catalog[id]||profile!==0&&!next.catalog[id].raw?.star_profiles?.[profile]||result.issues.some(x=>x.startsWith('Invalid')))throw Error(result.issues.join('; '));
 // A proposal is not an observed configuration. Never change original import or verified stats.
 c.quickCandidate={profile,missing:structuredClone(missing),...result,revision:c.revision,recorded:new Date().toISOString()};return next;
}
export function coverage(cars,catalog){return cars.filter(c=>c.active).map(c=>{const r=catalog[c.raw.carId],p=preview(c,r,c.raw.upgStar);return {id:c.raw.carId,name:c.raw.car,owned:c.raw.star,profile:c.raw.upgStar,matched:!!r,complete:Object.values(p.stats).every(finite),issues:p.issues};});}
