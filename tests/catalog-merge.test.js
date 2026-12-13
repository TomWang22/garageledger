import test from 'node:test';import assert from 'node:assert/strict';import {mergeReferences} from '../src/catalog-merge.js';import {parseRankTable} from '../src/rank-ingest.js';import {preview} from '../src/quick-config.js';
const r=(provider,raw,release_id=1)=>({car_id:'x',name:'Fixture',provider,release_id,raw});
test('complementary providers preserve profiles and effects',()=>{const [x]=mergeReferences([r('asec',{star_profiles:{5:{stats:{rank:100},epic:{nitro:2}}},max_stars:6}),r('a9',{epic_effects:{nitro:{rank_gain:7,rank_validated:false}}})]);assert.equal(x.raw.star_profiles[5].stats.rank,100);assert.equal(x.raw.epic_effects.nitro.rank_gain,7);assert.equal(x.max_stars,6);assert.equal(x.raw.source_releases.length,2)});
test('single-provider catalog retains provider identity',()=>{const [x]=mergeReferences([r('asec',{stock_stats:{rank:100}})]);assert.equal(x.provider,'asec');assert.equal(x.release_id,'1');assert.equal(x.stock_stats.rank,100)});
test('zero and false not overwritten by missing',()=>{const [x]=mergeReferences([r('a',{evo_supported:false,star_profiles:{1:{epic:{nitro:0}}}}),r('b',{evo_supported:null})]);assert.equal(x.evo_supported,false);assert.equal(x.raw.star_profiles[1].epic.nitro,0)});
test('conflict blocks calculation, retains evidence',()=>{const [x]=mergeReferences([r('a',{stock_stats:{rank:100}}),r('b',{stock_stats:{rank:101}})]);assert.equal(x.stock_stats.rank,null);assert.equal(x.raw.conflicts.length,1);assert.equal(preview({raw:{star:3}},x,0).stats.rank,null)});
test('validation cannot be borrowed from another provider',()=>{const [x]=mergeReferences([r('a',{epic_effects:{nitro:{rank_gain:7}}}),r('b',{epic_effects:{nitro:{rank_validated:true}}})]);assert.equal(x.raw.epic_effects.nitro.rank_validated,false)});
test('conflicting cost schedules not complete',()=>{const [x]=mergeReferences([r('a',{upgrade_costs:[{credits:1}],upgrade_costs_complete:true}),r('b',{upgrade_costs:[{credits:2}]})]);assert.equal(x.raw.upgrade_costs_complete,false);assert.equal(x.raw.upgrade_costs,null)});
test('reject multiple releases of same provider in merge input',()=>assert.throws(()=>mergeReferences([r('a',{}),r('a',{},2)])));
const text='### Rank per Import Part\nStat | Uncommon | Rare | Epic\nTop Speed | +1 rank | +2 rank | +3 rank\nAcceleration | +4 rank | +5 rank | +6 rank\nHandling | +7 rank | +8 rank | +9 rank\nNitro | +10 rank | +11 rank | +12 rank\n### Other';const meta={carId:'x',name:'Fixture',sourceUrl:'https://a9garage.pages.dev/car/x'};
test('rank adapter preserves published effects as unvalidated',()=>{const x=parseRankTable(text,meta);assert.equal(x.epic_effects.nitro.rank_gain,12);assert.equal(x.epic_effects.nitro.rank_validated,false);assert.equal(x.rank_effects.handling.rare,8)});
test('rank adapter rejects missing row',()=>assert.throws(()=>parseRankTable(text.replace(/Nitro[^\n]+\n/,''),meta)));
test('cost completeness cannot be borrowed from another source',()=>{const [x]=mergeReferences([r('a',{upgrade_costs:[{credits:1}]}),r('b',{upgrade_costs_complete:true})]);assert.equal(x.raw.upgrade_costs_complete,false)});
test('conflicting evo_parts null without fabricating a blend or blocking stock merge',()=>{
  const [x]=mergeReferences([
    r('asec',{evo_supported:true,evo_parts:{engine:[{id:'engine_overload'}]},stock_stats:{rank:2548}}),
    r('a9',{evo_supported:true,evo_parts:{engine:[{id:'engine_overlaod'}]},stock_stats:{rank:2548}}),
  ]);
  assert.equal(x.stock_stats.rank,2548);
  assert.equal(x.raw.evo_parts.engine,null);
  assert.ok(x.raw.conflicts.some((c)=>c.path==='evo_parts.engine'));
  assert.equal(x.raw.calculation_blocked,false);
});
test('full no-EIP endpoint avoids unsupported incremental effects',()=>{const stats={rank:90,top_speed_mph:100,acceleration:50,handling:40,nitro:30};const ref={max_stars:3,raw:{star_profiles:{3:{epic:{top_speed:1,acceleration:0,handling:0,nitro:1},stats:{...stats,rank:100}}},no_eip_stats:stats}};assert.deepEqual(preview({raw:{star:3}},ref,3,{top_speed:1,nitro:1}).stats,stats);assert.equal(preview({raw:{star:3}},ref,3,{nitro:1}).stats.rank,null)});
