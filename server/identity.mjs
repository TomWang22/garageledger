// Never accept a tenant identifier from the request body or query string.
export async function resolveIdentity(header,config,fetcher=fetch){
 if(config.mode==='local')return 'local';
 if(config.mode!=='account'||!config.url||!config.key)throw Error('Account mode is not configured');
 const match=/^Bearer ([^\s]+)$/.exec(header??'');if(!match)return null;
 const r=await fetcher(new URL('/auth/v1/user',config.url),{headers:{apikey:config.key,Authorization:header},signal:AbortSignal.timeout(8000),redirect:'error'});
 if(r.status===401||r.status===403)return null;if(!r.ok)throw Error('Identity provider unavailable');
 const user=await r.json();return typeof user.id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id)?`account:${user.id.toLowerCase()}`:null;
}
