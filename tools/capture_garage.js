// User-initiated capture of their own visible garage cards. No network calls,
// cookies, account tokens, localStorage, or hidden application state.
(async()=>{
 if(location.origin!=='https://a9garage.pages.dev')throw Error('Open your A9Garage garage first');
 const file=document.createElement('input');file.type='file';file.accept='.json,application/json';
 const chosen=await new Promise((resolve,reject)=>{file.onchange=()=>resolve(file.files[0]);file.oncancel=()=>reject(Error('Cancelled'));file.click()});
 const doc=JSON.parse(await chosen.text());if(doc.a9garage_export!==1||!Array.isArray(doc.cars))throw Error('Expected A9Garage export');
 const norm=s=>s.normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu,' ').trim().toLowerCase();
 const buttons=[...document.querySelectorAll('button,[role=button]')].filter(b=>norm(b.innerText||'')==='edit'&&b.getClientRects().length);
 const records=[],unmatched=[];
 for(const b of buttons){let el=b.parentElement,found=false;for(let i=0;el&&i<12;i++,el=el.parentElement){
  const t=el.innerText||'',n=norm(t);if(!['top speed','acceleration','handling','nitro'].every(k=>n.includes(k)))continue;
  if(buttons.filter(x=>el.contains(x)).length!==1)break;
  const matches=doc.cars.filter(c=>!c.locked&&typeof c.car==='string'&&(' '+n+' ').includes(' '+norm(c.car)+' '));
  // Exact visible line matches disambiguate similar names where possible.
  const exact=matches.filter(c=>t.split('\n').some(line=>norm(line)===norm(c.car)));
  const candidates=exact.length===1?exact:matches.filter(c=>!matches.some(other=>other!==c&&(' '+norm(other.car)+' ').includes(' '+norm(c.car)+' '))); 
  if(candidates.length!==1)continue;
  records.push({carId:candidates[0].carId,raw_visible_text:t,source:'website_display_unverified'});found=true;break;
 }if(!found)unmatched.push('Unmatched visible Edit control');}
 const counts=new Map();for(const r of records)counts.set(r.carId,(counts.get(r.carId)||0)+1);
 const unique=records.filter(r=>counts.get(r.carId)===1);const result={schema:'garageledger-display-capture-1',captured_at:new Date().toISOString(),source_url:location.origin+location.pathname,exported_at:doc.exported_at,records:unique,missing_car_ids:doc.cars.filter(c=>!c.locked&&!unique.some(r=>r.carId===c.carId)).map(c=>c.carId),unmatched_controls:unmatched.length,duplicate_ids:[...counts].filter(x=>x[1]>1).map(x=>x[0])};
 const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='garageledger-display-capture.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);console.log('Captured',unique.length,'cards; missing',result.missing_car_ids.length);
})();
