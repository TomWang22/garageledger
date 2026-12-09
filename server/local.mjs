import {mergeReferences} from '../src/catalog-merge.js';
import {resolveIdentity} from './identity.mjs';
import http from 'node:http';
import {empty,ingest} from '../src/model.js';
import pg from 'pg';
const {Pool}=pg;
const pool=new Pool({host:'127.0.0.1',port:Number(process.env.GL_DB_PORT||5545),database:'garageledger',user:'garageledger',password:process.env.GL_DB_PASSWORD});
const authConfig={mode:process.env.GL_AUTH_MODE||'local',url:process.env.GL_SUPABASE_URL,key:process.env.GL_SUPABASE_PUBLISHABLE_KEY};
if(!['local','account'].includes(authConfig.mode)||authConfig.mode==='account'&&(!authConfig.url||!authConfig.key))throw Error('Invalid auth configuration');
const port=Number(process.env.GL_API_PORT||8787);
const allowed=new Set(['http://127.0.0.1:5173','http://localhost:5173']);
function reply(res,status,data){res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));}
http.createServer(async(req,res)=>{try{
 const origin=req.headers.origin;if(origin&&!allowed.has(origin))return reply(res,403,{error:'Origin not allowed'});
 if(origin)res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization');res.setHeader('Access-Control-Allow-Methods','GET, PUT, OPTIONS');
 if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
 if(req.url==='/health'&&req.method==='GET'){await pool.query('SELECT 1');return reply(res,200,{ok:true,mode:authConfig.mode});}
 if(req.url==='/catalog'&&req.method==='GET'){const {rows}=await pool.query('SELECT DISTINCT ON (v.car_id,r.provider) v.*,c.name,r.provider,r.version,r.source_url FROM car_versions v JOIN cars c USING(car_id) JOIN catalog_releases r ON r.id=v.release_id ORDER BY v.car_id,r.provider,r.id DESC');return reply(res,200,mergeReferences(rows));}
 if(req.url!=='/workspace')return reply(res,404,{error:'Not found'});
 const identity=await resolveIdentity(req.headers.authorization,authConfig);if(!identity)return reply(res,401,{error:'Authentication required'});
 if(req.method==='GET'){const {rows}=await pool.query("SELECT revision::text,state FROM workspaces WHERE id=$1",[identity]);return reply(res,200,rows[0]??{revision:'0',state:null});}
 if(req.method==='PUT'){let body='';for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>20_000_000)return reply(res,413,{error:'Backup too large'});}let d;try{d=JSON.parse(body);}catch{return reply(res,400,{error:'Invalid JSON'});}if(!/^\d+$/.test(String(d.revision))||d.state?.schema!=='garageledger-1'||!Array.isArray(d.state.cars)||!Array.isArray(d.state.imports))return reply(res,400,{error:'Invalid snapshot'});
 try{ingest(empty(),d.state)}catch(e){return reply(res,400,{error:e.message})}
 const {rows}=await pool.query("INSERT INTO workspaces(id,revision,state) SELECT $3,1,$2::jsonb WHERE $1::bigint=0 OR EXISTS(SELECT 1 FROM workspaces WHERE id=$3) ON CONFLICT(id) DO UPDATE SET revision=workspaces.revision+1,state=excluded.state,updated_at=now() WHERE workspaces.revision=$1::bigint RETURNING revision::text",[d.revision,JSON.stringify(d.state),identity]);return reply(res,rows.length?200:409,rows[0]??{error:'Revision conflict; reload before saving'});}
 return reply(res,405,{error:'Method not allowed'});
 }catch(e){console.error(e.message);reply(res,503,{error:'Database unavailable or request failed'});}}).listen(port,'127.0.0.1',()=>console.log(`Local API http://127.0.0.1:${port}`));
