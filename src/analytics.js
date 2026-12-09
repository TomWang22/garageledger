// Costs are reference prices, not historical spending. Unknown is never zero.
export function investment(car, ref) {
 const rows=ref?.raw?.upgrade_costs??ref?.upgrade_costs;
 if(!Array.isArray(rows)||!rows.length)return {installed:null,remaining:null,known:0,total:0};
 let installed=0,remaining=0,known=0;
 for(const r of rows){const count=car.parts?.[r.metric]?.[r.kind];if(!Number.isInteger(count)||count<0||!Number.isSafeInteger(r.credits)||r.credits<0||!Number.isInteger(r.slot)||r.slot<1)continue;known++;if(count>=r.slot)installed+=r.credits;else remaining+=r.credits;}
 // Explicit completeness is required: a partial catalog is not a total.
 const complete=ref?.raw?.upgrade_costs_complete===true||ref?.upgrade_costs_complete===true;
 return {installed:complete&&known===rows.length?installed:null,remaining:complete&&known===rows.length?remaining:null,known,total:rows.length,knownInstalled:installed,knownRemaining:remaining};
}
export function coverage(cars){return {total:cars.length,verified:cars.filter(c=>c.status==='verified').length,captured:cars.filter(c=>c.displayCapture?.parsed&&c.displayCapture.revision===c.revision).length,classified:cars.filter(c=>c.class).length,starKnown:cars.filter(c=>c.maxStars!=null).length};}
export function compareSort(cars,key,descending=true){return [...cars].sort((a,b)=>{const x=a.status==='verified'?a.current?.[key]:null,y=b.status==='verified'?b.current?.[key]:null;return x==null?(y==null?a.raw.car.localeCompare(b.raw.car):1):y==null?-1:(descending?y-x:x-y)||a.raw.car.localeCompare(b.raw.car);});}
