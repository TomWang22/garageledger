import test from 'node:test';import assert from 'node:assert/strict';import {validateEffectEvidence} from '../src/effect-evidence.js';
const b={rank:1000,top_speed_mph:200,acceleration:80,handling:70,nitro:60};const r={carId:'fixture',gameVersion:'test',evidenceId:'1',profile:5,attribute:'handling',missingBefore:2,standardBaselineConfirmed:true,modifiersInactive:true,before:b,after:{...b,rank:1010,handling:71}};
test('single transition stays unvalidated',()=>{const [x]=validateEffectEvidence([r]);assert.equal(x.stat_gain,1);assert.equal(x.rank_gain,10);assert.equal(x.validated,false)});
test('conflicting repeated observations withheld independently',()=>{const [x]=validateEffectEvidence([r,{...r,evidenceId:'2',after:{...r.after,rank:1011}}]);assert.equal(x.rank_gain,null);assert.equal(x.stat_gain,1)});
test('game versions and slot transitions remain separate',()=>assert.equal(validateEffectEvidence([r,{...r,gameVersion:'other'},{...r,missingBefore:1}]).length,3));
test('reject other changed stats',()=>assert.throws(()=>validateEffectEvidence([{...r,after:{...r.after,nitro:61}}])));
test('reject duplicate evidence',()=>assert.throws(()=>validateEffectEvidence([r,r])));
test('reject active modifiers',()=>assert.throws(()=>validateEffectEvidence([{...r,modifiersInactive:false}])));
