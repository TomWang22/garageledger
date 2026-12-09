// Parse a user-authorized rendered ASEC text capture. Never infer omitted data.
import {attributes} from './quick-config.js';
const num=s=>s==null||!/^\d[\d,]*(?:\.\d+)?$/.test(s.trim())?null:Number(s.replaceAll(',',''));
const get=(text,label)=>num(text.match(new RegExp('^'+label+'\\s*:\\s*([^\\n]+)','mi'))?.[1]);
const stats=(t,unit)=>({rank:get(t,'Rank'),top_speed_mph:get(t,'Top Speed')==null?null:get(t,'Top Speed')/(unit==='km/h'?1.609344:1),acceleration:get(t,'Acceleration'),handling:get(t,'Handling'),nitro:get(t,'Nitro')});
const mapCounts=(t,label)=>{const a=t.match(new RegExp('^'+label+'\\s*:\\s*(\\d+)\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)\\s*$','mi'));return a?Object.fromEntries(attributes.map((k,i)=>[k,Number(a[i+1])])):null;};
export function parseAsec(text,{carId,name,maxStars,carClass,sourceUrl,speedUnit,orderConfirmed=false}){
 if(!carId||!name||!Number.isInteger(maxStars)||maxStars<1||maxStars>6||!['D','C','B','A','S'].includes(carClass)||!/^https:\/\/asec\.tools\/cars\/\d+$/.test(sourceUrl)||!['km/h','mph'].includes(speedUnit)||!orderConfirmed)throw Error('Explicit identity, unit and attribute order confirmation required');
 text=text.replace(/\r/g,'').replace(/^\s*#{1,6} +/gm,'').replace(/^[ \t]+|[ \t]+$/gm,'');
 const start=text.search(/^Stock Stats\s*$/m);if(start<0)throw Error('Stock section missing');text=text.slice(start);
 const sections=[...text.matchAll(/^(Stock Stats|★{1,6}|MAX, No EIP|Upgrades Cost|Garage Value|Top Speeds)\s*$/gm)];
 const profiles={},issues=[],costs={},prices={};let stock=null,noEip=null;
 for(let i=0;i<sections.length;i++){const h=sections[i][1],t=text.slice(sections[i].index+sections[i][0].length,sections[i+1]?.index??text.length);
 if(h==='Stock Stats'){if(stock)throw Error('Duplicate stock');stock=stats(t,speedUnit);}
 else if(h==='MAX, No EIP'){noEip=stats(t,speedUnit);}
 else if(h==='Upgrades Cost'){for(const m of t.matchAll(/^Stage (\d+):\s*([\d,]+)$/gm))costs[Number(m[1])]=num(m[2]);for(const [k,l] of [['common','Uncommon'],['rare','Rare'],['epic','Epic']])prices[k]=get(t,l+' Import Part');}
 else if(/^★+$/.test(h)){const s=h.length;if(s>maxStars||profiles[s])throw Error('Invalid or duplicate star section');profiles[s]={stats:stats(t,speedUnit),stage:get(t,'Stage'),common:mapCounts(t,'Uncommon Parts'),rare:mapCounts(t,'Rare Parts'),epic:mapCounts(t,'Epic Parts'),cumulative_cost:get(t,'Cumulative')};}
 }
 if(!stock)throw Error('Stock section missing');
 const rows=[];let complete=true,prev=null;
 for(let s=1;s<=maxStars;s++){const p=profiles[s];if(!p||!Number.isInteger(p.stage)||p.stage<0||!p.common||!p.rare||!p.epic){issues.push('Incomplete requirements at '+s);complete=false;continue;}
 let total=0,valid=true;for(const a of attributes){for(const [k,n] of [['stage',p.stage],['common',p.common[a]],['rare',p.rare[a]],['epic',p.epic[a]]]){const before=prev?(k==='stage'?prev.stage:prev[k][a]):0;if(n<before){valid=false;continue;}for(let slot=1;slot<=n;slot++){const price=k==='stage'?costs[slot]:prices[k];if(!Number.isSafeInteger(price)||price<0){valid=false;continue;}total+=price;if(slot>before)rows.push({metric:a,kind:k,slot,credits:price,required_stars:s});}}}if(!valid||total!==p.cumulative_cost){issues.push('Cost reconciliation failed at '+s);complete=false;}prev=p;}
 return {car_id:carId,name,class:carClass,max_stars:maxStars,stock_stats:stock,max_stats:profiles[maxStars]?.stats??null,star_profiles:profiles,no_eip_stats:noEip,upgrade_costs:complete?rows:[],upgrade_costs_complete:complete,source_url:sourceUrl,source_speed_unit:speedUnit,issues};
}
