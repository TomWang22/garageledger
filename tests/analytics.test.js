import test from 'node:test';import assert from 'node:assert/strict';import {investment,compareSort,coverage} from '../src/analytics.js';
const rows=[{metric:'nitro',kind:'stage',slot:1,credits:100},{metric:'nitro',kind:'stage',slot:2,credits:200}];
test('complete cost schedule and installed counts calculate exact standard value',()=>{const r=investment({parts:{nitro:{stage:1}}},{upgrade_costs:rows,upgrade_costs_complete:true});assert.equal(r.installed,100);assert.equal(r.remaining,200)});
test('unknown configuration and incomplete schedule do not become totals',()=>{assert.equal(investment({parts:{}},{upgrade_costs:rows,upgrade_costs_complete:true}).installed,null);assert.equal(investment({parts:{nitro:{stage:1}}},{upgrade_costs:rows}).remaining,null)});
test('sorting excludes stale values and keeps unknown last',()=>{const c=(name,rank,status)=>({raw:{car:name},current:{rank},status});assert.deepEqual(compareSort([c('stale',900,'stale'),c('a',10,'verified'),c('b',20,'verified')],'rank').map(c=>c.raw.car),['b','a','stale'])});
test('coverage does not count stale captures',()=>assert.equal(coverage([{revision:2,displayCapture:{parsed:{},revision:1}}]).captured,0));
