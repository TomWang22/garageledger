async function collect(doc){
 const norm=s=>s.normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu,' ').trim().toLowerCase();
 if(location.origin!=='https://a9garage.pages.dev')throw Error('Open A9Garage first');
 const buttons=[...document.querySelectorAll('button,[role=button]')].filter(b=>norm(b.innerText||'')==='edit'&&b.getClientRects().length);
 const records=[];let unmatched=0;
 for(const b of buttons){let matched=false;for(let el=b.parentElement,i=0;el&&i<12;el=el.parentElement,i++){
  const t=el.innerText||'',n=norm(t);if(!['top speed','acceleration','handling','nitro'].every(k=>n.includes(k)))continue;
  if(buttons.filter(x=>el.contains(x)).length!==1)break;
  const ids=[...el.querySelectorAll('a[href]')].map(a=>{try{return new URL(a.href).pathname.match(/^\/car\/([a-z0-9-]+)\/?$/)?.[1]}catch{return null}}).filter(Boolean);
  const linked=doc.cars.filter(c=>!c.locked&&ids.includes(c.carId));
  const names=doc.cars.filter(c=>!c.locked&&(' '+n+' ').includes(' '+norm(c.car)+' '));
  const longest=names.filter(c=>!names.some(o=>o!==c&&(' '+norm(o.car)+' ').includes(' '+norm(c.car)+' ')));
  const candidates=linked.length?linked:longest;if(candidates.length!==1)continue;
  records.push({carId:candidates[0].carId,raw_visible_text:t,match_method:linked.length?'public-car-link':'name-heuristic'});matched=true;break;
 }if(!matched)unmatched++;}
 const counts=new Map();for(const r of records)counts.set(r.carId,(counts.get(r.carId)||0)+1);const unique=records.filter(r=>counts.get(r.carId)===1);
 return {schema:'garageledger-display-capture-1',captured_at:new Date().toISOString(),source_url:location.origin+location.pathname,exported_at:doc.exported_at,records:unique,missing_car_ids:doc.cars.filter(c=>!c.locked&&!unique.some(r=>r.carId===c.carId)).map(c=>c.carId),unmatched_controls:unmatched,duplicate_ids:[...counts].filter(x=>x[1]>1).map(x=>x[0])};
}
document.getElementById('capture').onclick=async()=>{const status=document.getElementById('status');try{const file=document.getElementById('file').files[0];if(!file)throw Error('Choose the matching ownership file');const doc=JSON.parse(await file.text());if(doc.a9garage_export!==1||typeof doc.exported_at!=='string'||!Array.isArray(doc.cars)||doc.cars.some(c=>typeof c.car!=='string'||typeof c.carId!=='string'||typeof c.locked!=='boolean'))throw Error('Invalid export');const [tab]=await chrome.tabs.query({active:true,currentWindow:true});if(new URL(tab.url).origin!=='https://a9garage.pages.dev')throw Error('Open A9Garage first');const [{result}]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:collect,args:[doc]});const u=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download='garageledger-display-capture.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);status.textContent=`Matched ${result.records.length}; missing ${result.missing_car_ids.length}. Review before importing.`}catch(e){status.textContent=e.message}};
