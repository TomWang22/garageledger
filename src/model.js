import {invalidateBlueprintInventory, recordBlueprintInventory, replaceOwnershipRaw} from './blueprint-inventory.js';
import {expandCatalogMirror} from './catalog-mirror.js';

export const metrics=[['rank','Rank',0],['top_speed_mph','Top speed (mph)',1],['acceleration','Acceleration',2],['handling','Handling',2],['nitro','Nitro',2]];
export const empty=()=>({schema:'garageledger-1',cars:[],imports:[],catalog:{}});

/** Locked cars aren't active; use the last full roster plus subsequent additions. */
export function currentLockedCars(state) {
  const present = new Set();
  let hasSnapshot = false;
  for (let i = state.imports.length - 1; i >= 0; i--) {
    const source = state.imports[i]?.source;
    if ((source?.a9garage_export === 1 || source?.local_schema === 2) && Array.isArray(source.cars)) {
      for (const row of source.cars) present.add((source.local_schema === 2 ? row?.imported : row)?.carId);
      hasSnapshot = true;
      break;
    }
    if (source?.schema === 'garageledger-onboarding-catalog-1' && Array.isArray(source.car_ids)) {
      for (const id of source.car_ids) present.add(id);
      if (source.replaceRoster) {
        hasSnapshot = true;
        break;
      }
    }
    if (source?.schema === 'garageledger-acquisition-review-1' && Array.isArray(source.confirmed)) {
      for (const id of source.confirmed) present.add(id);
    }
  }
  // Without a full snapshot, older backups may contain cars predating their import history.
  return state.cars.filter(car => car.raw.locked === true && (!hasSnapshot || present.has(car.raw.carId)));
}

/** Inventory is personal wallet data, not a new performance/configuration revision. */
export function updateBlueprintInventory(state, carId, edits, recordedAt) {
  const index = state.cars.findIndex(car => car.raw.carId === carId);
  if (index < 0) throw new Error('Car unavailable');
  const cars = state.cars.slice();
  cars[index] = recordBlueprintInventory(cars[index], edits, recordedAt);
  return {...state, cars};
}

export function replaceRosterOwnership(car, raw) {
  // Older backups may still have a current-looking wallet on a removed car.
  if (car.active === false && !raw.locked) invalidateBlueprintInventory(car);
  replaceOwnershipRaw(car, raw);
  car.active = !raw.locked;
}

export function removeOmittedRosterCars(cars, retainedIds) {
  for (const car of cars) {
    if (retainedIds.has(car.raw.carId)) continue;
    invalidateBlueprintInventory(car); // Locked cars may already be inactive.
    if (!car.active) continue;
    car.active = false;
    car.revision++;
    if (car.current) car.status = 'stale';
  }
}

const clone=x=>JSON.parse(JSON.stringify(x));
const signature=r=>JSON.stringify(['star','upgStar','manualRank','oc','evo','noEip','locked'].map(k=>r[k]??null));
export function ingest(state,doc,options){
 if(doc.schema==='garageledger-1') {doc=expandCatalogMirror(doc);const allowPinsOnly=options?.allowPinsOnly===true&&doc.workspace_storage==='pins-v1'&&doc.reference_pins!=null&&typeof doc.reference_pins==='object'&&!Array.isArray(doc.reference_pins)&&(doc.catalog==null||typeof doc.catalog!=='object');if(!Array.isArray(doc.cars)||!Array.isArray(doc.imports)||(!allowPinsOnly&&(!doc.catalog||typeof doc.catalog!=='object')))throw Error('Invalid backup');let ids=new Set();for(const c of doc.cars){check(c.raw,ids);if(!Array.isArray(c.history)||!Number.isInteger(c.revision)||!['verified','draft','stale','missing'].includes(c.status))throw Error('Invalid backup record');if(c.current)validate(c.current,c.status==='verified');}return clone(doc);}
 if(![1].includes(doc.a9garage_export)&&doc.local_schema!==2)throw Error('Unsupported import format');if(!Array.isArray(doc.cars))throw Error('Missing cars');
 const ids=new Set(), next=clone(state), old=new Map(next.cars.map(c=>[c.raw.carId,c]));
 for(const item of doc.cars){const r=doc.local_schema===2?item.imported:item;check(r,ids);let c=old.get(r.carId);if(!c){c={raw:r,revision:0,current:null,status:'missing',history:[],class:null,maxStars:null,build:'Unknown',parts:{},evoParts:{},active:!r.locked};next.cars.push(c);}else{if(signature(c.raw)!==signature(r)||c.active===r.locked){c.revision++;if(c.current)c.status='stale';}replaceRosterOwnership(c,r);}
 if(doc.local_schema===2){c.legacyModes=clone(item.modes??{});const mode=r.evo?'EVO':r.oc?'Overclock':'Normal';const observation=item.modes?.[mode];if(!c.current&&observation?.data){const v=validate(observation.data,false);c.current={...v,mode,recorded:observation.recorded??null};c.status='draft';c.class=observation.data.car_class??null;c.build=observation.data.build??'Unknown';}}}
 removeOmittedRosterCars(next.cars,ids);
 next.imports.push({at:new Date().toISOString(),source:clone(doc)});return next;
}
function check(r,ids){if(!r||typeof r.carId!=='string'||!r.carId||ids.has(r.carId)||typeof r.car!=='string'||typeof r.locked!=='boolean'||!Number.isInteger(r.star)||r.star<0)throw Error('Invalid or duplicate car record');ids.add(r.carId);}
export function validate(input,verified){const out={};for(const [k] of metrics){const v=input[k];if(v===null||v===undefined||v===''){if(verified)throw Error('All five stats required');out[k]=null;continue;}const n=Number(v);if(typeof v==='boolean'||!Number.isFinite(n)||n<=0||(k==='rank'&&!Number.isInteger(n)))throw Error('Invalid '+k);out[k]=n;}return out;}
export function save(state,id,fields,verified=false){const next=clone(state),c=next.cars.find(c=>c.raw.carId===id&&c.active);if(!c)throw Error('Car unavailable');const v=validate(fields,verified);let stars=Number(fields.stars??c.raw.star),max=fields.maxStars===''||fields.maxStars==null?null:Number(fields.maxStars);if(!Number.isInteger(stars)||stars<1||max!==null&&(!Number.isInteger(max)||max<stars))throw Error('Invalid star count');if(c.current)c.history.push({data:c.current,status:c.status,revision:c.revision,configuration:{raw:c.raw,parts:c.parts,evoParts:c.evoParts,build:c.build}});if(stars!==c.raw.star)c.revision++;replaceOwnershipRaw(c,{...c.raw,star:stars});c.maxStars=max;c.class=['D','C','B','A','S'].includes(fields.class)?fields.class:null;c.build=fields.build??c.build;c.current={...v,recorded:new Date().toISOString(),source:verified?'manual in-game observation':'manual draft',mode:c.raw.evo?'EVO':c.raw.oc?'Overclock':'Normal'};c.status=verified?'verified':'draft';return next;}
export function updateParts(state,id,parts,evoParts,extras){const next=clone(state),c=next.cars.find(c=>c.raw.carId===id&&c.active);if(!c)throw Error('Car unavailable');c.history.push({data:c.current,status:c.status,revision:c.revision,configuration:{raw:c.raw,parts:c.parts,evoParts:c.evoParts,build:c.build,evo_configuration:c.evo_configuration??null}});c.parts=parts;c.evoParts=evoParts;if(extras&&Object.prototype.hasOwnProperty.call(extras,'evo_configuration'))c.evo_configuration=extras.evo_configuration;c.revision++;if(c.current)c.status='stale';return next;}
export const actual=c=>c.status==='verified'?c.current:null;
export const delta=(a,b)=>a==null||b==null?null:a-b;
