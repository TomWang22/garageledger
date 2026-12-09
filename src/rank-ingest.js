import {attributes} from './quick-config.js';
// Strict adapter for reviewed pipe-table text; does not assume source ranks equal game increments.
export function parseRankTable(text,{carId,name,sourceUrl}){
 if(!carId||!name||!/^https:\/\/a9garage\.pages\.dev\/car\/[a-z0-9-]+$/.test(sourceUrl))throw Error('Explicit mapped vehicle and source required');
 const lines=text.split(/\r?\n/), start=lines.findIndex(l=>/^\s*(?:#+\s*)?Rank per Import Part\s*$/i.test(l));if(start<0)throw Error('Rank per Import Part section missing');
 const labels={'top speed':'top_speed',acceleration:'acceleration',handling:'handling',nitro:'nitro'},parts={};
 for(const line of lines.slice(start+1)){if(/^\s*#+\s/.test(line))break;const cells=line.trim().replace(/^\||\|$/g,'').split('|').map(x=>x.trim());const a=labels[cells[0]?.toLowerCase()];if(!a)continue;if(parts[a]||cells.length!==4)throw Error('Ambiguous rank row '+a);const values=cells.slice(1).map(x=>x.match(/^\+(\d+)\s+rank\b/i)?.[1]);if(values.some(x=>x===undefined||!Number.isSafeInteger(Number(x))))throw Error('Invalid rank row '+a);parts[a]=Object.fromEntries(['common','rare','epic'].map((k,i)=>[k,Number(values[i])]));}
 if(attributes.some(a=>!parts[a]))throw Error('Incomplete rank table');
 return {car_id:carId,name,source_url:sourceUrl,rank_effects:parts,epic_effects:Object.fromEntries(attributes.map(a=>[a,{rank_gain:parts[a].epic,rank_validated:false}]))};
}
