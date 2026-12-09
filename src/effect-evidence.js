import {attributes} from './quick-config.js';
// Evidence is scoped to a particular car, game version, profile and missing-slot transition.
// It is never promoted to a global uniform-effect assertion.
export function validateEffectEvidence(records){
 const groups=new Map();
 for(const r of records){
  if(!r.carId||!r.gameVersion||!r.evidenceId||!Number.isInteger(r.profile)||r.profile<1||r.profile>6||!attributes.includes(r.attribute)||!Number.isInteger(r.missingBefore)||r.missingBefore<1||r.missingBefore>64||r.standardBaselineConfirmed!==true||r.modifiersInactive!==true)throw Error('Invalid evidence context');
  const key=JSON.stringify([r.carId,r.gameVersion,r.profile,r.attribute,r.missingBefore]);
  if(!groups.has(key))groups.set(key,[]);const g=groups.get(key);if(g.some(x=>x.evidenceId===r.evidenceId))throw Error('Duplicate evidence ID');
  const statKey=r.attribute==='top_speed'?'top_speed_mph':r.attribute;
  const b=r.before,a=r.after;
  if(!b||!a||!['rank','top_speed_mph','acceleration','handling','nitro'].every(k=>Number.isFinite(b[k])&&Number.isFinite(a[k])&&b[k]>0&&a[k]>0)||!Number.isInteger(b.rank)||!Number.isInteger(a.rank))throw Error('Complete positive observations required');
  if(attributes.some(k=>k!==r.attribute&&b[k==='top_speed'?'top_speed_mph':k]!==a[k==='top_speed'?'top_speed_mph':k]))throw Error('Other attributes changed');
  const gain=a[statKey]-b[statKey],rank=a.rank-b.rank;if(gain<0||rank<0)throw Error('Negative gain');
  g.push({evidenceId:r.evidenceId,stat_gain:Number(gain.toFixed(8)),rank_gain:rank});
 }
 return [...groups].map(([key,g])=>{const [carId,gameVersion,profile,attribute,missingBefore]=JSON.parse(key);return {carId,gameVersion,profile,attribute,missingBefore,evidence:g,stat_gain:g.every(x=>x.stat_gain===g[0].stat_gain)?g[0].stat_gain:null,rank_gain:g.every(x=>x.rank_gain===g[0].rank_gain)?g[0].rank_gain:null,status:g.length>1?'repeated_observation':'single_observation',validated:false};});
}
