import {toCanonicalMph} from './speed-units.js';

// Conservative parser for visible A9Garage cards. Candidates are NOT observations.
export function parseCard(text) {
 const flat=text.replace(/\s+/g,' ').trim();
 const labels=[['top_speed','TOP SPEED\\s*\\((MPH|KM/H)\\)'],['acceleration','ACCELERATION'],['handling','HANDLING'],['nitro','NITRO']];
 const regex=new RegExp(labels.map(([k,l])=>`(?<${k}>${l})`).join('|'),'gi');
 const hits=[...flat.matchAll(regex)];
 if(hits.length!==4||hits.some((h,i)=>!h.groups[labels[i][0]]))throw Error('Unexpected metric order');
 const metrics={};
 for(let i=0;i<4;i++){
  const h=hits[i], segment=flat.slice(h.index+h[0].length,hits[i+1]?.index??flat.length).trim();
  // No guessing when card layout includes extra numbers or unsupported labels.
  if(!/^\d+(?:\.\d+)?(?:\s*(?:[›→▸»]|\s)\s*\d+(?:\.\d+)?){1,2}$/.test(segment))throw Error('Ambiguous '+labels[i][0]+': '+segment);
  const values=segment.match(/\d+(?:\.\d+)?/g).map(Number);
  if(values.some(v=>!Number.isFinite(v)||v<=0))throw Error('Invalid metric');
  metrics[labels[i][0]]={stock:values[0],displayed:values[1],additional:values[2]??null};
 }
 return {speed_unit:hits[0][0].toUpperCase().includes('KM/H')?'km/h':'mph',metrics};
}
export function attachCapture(state,doc){
 if(doc.schema!=='garageledger-display-capture-1'||!Array.isArray(doc.records)||doc.records.length>1000||typeof doc.exported_at!=='string'||!state.imports.some(x=>x.source?.a9garage_export===1&&x.source.exported_at===doc.exported_at))throw Error('Import the matching original ownership export first');
 const last=state.imports.filter(x=>x.source?.a9garage_export===1).at(-1)?.source;
 if(last?.exported_at!==doc.exported_at)throw Error('Capture does not match latest ownership import');
 const next=JSON.parse(JSON.stringify(state)), ids=new Set();let accepted=0, rejected=0;
 for(const r of doc.records){
  if(typeof r.carId!=='string'||ids.has(r.carId)||typeof r.raw_visible_text!=='string'||r.raw_visible_text.length>20000)throw Error('Malformed or duplicate capture record');ids.add(r.carId);
  const c=next.cars.find(c=>c.active&&c.raw.carId===r.carId);if(!c){rejected++;continue;}
  let parsed=null,error=null;try{parsed=parseCard(r.raw_visible_text);accepted++;}catch(e){error=e.message;rejected++;}
  c.displayCapture={raw:r.raw_visible_text,parsed,error,source:'website_display_unverified',captured_at:doc.captured_at??null,exported_at:doc.exported_at,revision:c.revision};
 }
 return {state:next,accepted,rejected};
}
export function candidateFields(c) {
  const cap = c.displayCapture;
  if (!cap?.parsed || cap.revision !== c.revision) return null;
  const {speed_unit, metrics: m} = cap.parsed;
  const speed = toCanonicalMph(m.top_speed.displayed, speed_unit);
  // Accel / handling / nitro: never apply mph/km/h conversion.
  return {
    top_speed_mph: speed.ambiguous ? null : Number(speed.mph.toFixed(1)),
    acceleration: m.acceleration.displayed,
    handling: m.handling.displayed,
    nitro: m.nitro.displayed,
  };
}
