import test from 'node:test';import assert from 'node:assert/strict';import {resolveIdentity} from '../server/identity.mjs';
const config={mode:'account',url:'https://example.invalid',key:'public'};
test('missing bearer never gets tenant',async()=>assert.equal(await resolveIdentity(undefined,config),null));
test('provider verified identity alone determines account key',async()=>{const id='12345678-1234-1234-1234-123456789abc';assert.equal(await resolveIdentity('Bearer test',config,async()=>({ok:true,json:async()=>({id})})),'account:'+id)});
test('invalid token and invalid returned id are rejected',async()=>{assert.equal(await resolveIdentity('Bearer x',config,async()=>({status:401,ok:false})),null);assert.equal(await resolveIdentity('Bearer x',config,async()=>({ok:true,json:async()=>({id:'local'})})),null)});
test('provider outage fails closed',async()=>assert.rejects(resolveIdentity('Bearer x',config,async()=>({status:503,ok:false}))));
