import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initialized, createOwner, acceptInvite, currentUser, login, sessionFor, revokeSession } from './store';
import { getWorkspace, postWorkspace } from './workspace';

const port=Number(process.env.PORT||8080);
const secure=process.env.COOKIE_SECURE==='true';
const publicOrigin=process.env.PUBLIC_ORIGIN ? new URL(process.env.PUBLIC_ORIGIN).origin : '';
if(publicOrigin && !/^https?:\/\//.test(publicOrigin))throw new Error('PUBLIC_ORIGIN must be HTTP or HTTPS.');
const cookieName=secure?'__Host-taskflow':'taskflow';
const base=resolve(dirname(fileURLToPath(import.meta.url)),'public');
const assets=Object.fromEntries([
 ['/', 'index.html','text/html; charset=utf-8'],
 ['/app.js','app.js','text/javascript; charset=utf-8'],
 ['/app.css','app.css','text/css; charset=utf-8'],
 ['/favicon.svg','favicon.svg','image/svg+xml']
].map(([path,file,type])=>[path,{data:readFileSync(resolve(base,file)),type}]));
const attempts=new Map<string,{count:number;until:number}>();
function rateLimit(key:string){
 const now=Date.now();
 if(attempts.size>10000)for(const [k,v] of attempts)if(v.until<now)attempts.delete(k);
 if(attempts.size>10000&&!attempts.has(key))return false;
 const v=attempts.get(key);
 if(!v||v.until<=now){attempts.set(key,{count:1,until:now+60000});return true;}
 return ++v.count<=12;
}
function cookie(raw:string,maxAge:number){return cookieName+'='+raw+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+maxAge+(secure?'; Secure':'')}
function session(req:IncomingMessage){return req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1)}
function headers(res:ServerResponse){
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('X-Frame-Options','DENY');
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
 if(secure)res.setHeader('Strict-Transport-Security','max-age=31536000');
}
const json=(data:unknown,status=200)=>Response.json(data,{status});
const fail=(message:string,status=400)=>json({error:message},status);
async function send(res:ServerResponse,response:Response){
 res.statusCode=response.status;
 response.headers.forEach((v,k)=>res.setHeader(k,v));
 res.end(Buffer.from(await response.arrayBuffer()));
}
function originAllowed(req:IncomingMessage){
 const origin=req.headers.origin;
 if(!origin||typeof origin!=='string')return false;
 const expected=publicOrigin||((secure?'https':'http')+'://'+req.headers.host);
 try{return new URL(origin).origin===new URL(expected).origin;}catch{return false}
}
async function body(req:IncomingMessage){
 if(!req.headers['content-type']?.toLowerCase().startsWith('application/json'))throw new Error('Expected JSON.');
 const chunks:Buffer[]=[];let length=0;
 for await(const chunk of req){
  length+=chunk.length;if(length>128*1024)throw new Error('Request is too large.');
  chunks.push(chunk);
 }
 const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('Invalid request.');
 return data;
}
const server=createServer(async(req,res)=>{
 headers(res);
 try{
  const path=new URL(req.url||'/','http://localhost').pathname;
  const method=req.method;
  const raw=session(req);
  if(method==='GET'||method==='HEAD'){
   if(path==='/health')return await send(res,json({ok:true}));
   if(path==='/api/auth/status')return await send(res,json({initialized:initialized(),signedIn:!!currentUser(raw)}));
   if(path==='/api/workspace'&&method==='GET')return await send(res,getWorkspace(currentUser(raw)));
   const asset=assets[path];
   if(asset){res.setHeader('Content-Type',asset.type);res.end(method==='HEAD'?undefined:asset.data);return;}
   return await send(res,fail('Not found.',404));
  }
  if(method!=='POST')return await send(res,fail('Method not allowed.',405));
  if(!originAllowed(req))return await send(res,fail('Invalid request origin.',403));
  if(!['/api/workspace','/api/auth/login','/api/auth/setup','/api/auth/accept','/api/auth/logout'].includes(path))return await send(res,fail('Not found.',404));
  let b;
  try{b=await body(req)}catch{return await send(res,fail('Invalid or oversized JSON request.'))}
  if(path==='/api/workspace')return await send(res,postWorkspace(currentUser(raw),b));
  if(path==='/api/auth/logout'){
   revokeSession(raw);res.setHeader('Set-Cookie',cookie('',0));return await send(res,json({ok:true}));
  }
  const addr=req.socket.remoteAddress||'unknown';
  if(!rateLimit('ip:'+addr))return await send(res,fail('Too many attempts. Try again in a minute.',429));
  try{
   const id=path==='/api/auth/login'?login(b.email,b.password):
    path==='/api/auth/setup'?createOwner(b):acceptInvite(b.token,b.password);
   revokeSession(raw);res.setHeader('Set-Cookie',cookie(sessionFor(id),604800));
   return await send(res,json({ok:true}));
  }catch(e){return await send(res,fail(e instanceof Error?e.message:'Authentication failed.',401));}
 }catch(e){console.error('Request failed',e instanceof Error?e.message:'Unknown error');if(!res.headersSent)await send(res,fail('Internal server error.',500));else res.end();}
});
server.requestTimeout=30000;
server.headersTimeout=10000;
server.listen(port,'0.0.0.0',()=>console.log('Taskflow listening on port '+port));
