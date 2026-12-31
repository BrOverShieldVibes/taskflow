import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync, existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { defaultWeights, palette, type Workspace, type Shoplist, type ShoppingItem } from '../app/model';

export const dataDir = resolve(process.env.DATA_DIR || 'data');
mkdirSync(dataDir, { recursive:true, mode:0o700 });
const dbPath = resolve(dataDir,'taskflow.sqlite');
export const db = new DatabaseSync(dbPath);
chmodSync(dbPath,0o600);
db.exec(`
 PRAGMA journal_mode=WAL;
 PRAGMA foreign_keys=ON;
 PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS workspace(id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS shopping(id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS invitations(hash TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL);
`);
type ShopState = Shoplist & {arrivals:ShoppingItem[]};
db.prepare('INSERT OR IGNORE INTO shopping VALUES (1,?)').run(JSON.stringify({shops:[{id:'general',name:'General'}],items:[],history:[],arrivals:[]}));
export const sha = (s:string)=>createHash('sha256').update(s).digest('hex');
export const token = ()=>randomBytes(32).toString('base64url');
export const email = (v:unknown)=>String(v||'').trim().toLowerCase();
export const validEmail = (v:string)=>v.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
export const same = (a:string,b:string)=>timingSafeEqual(Buffer.from(sha(a),'hex'),Buffer.from(sha(b),'hex'));
export const initialized = ()=>!!db.prepare('SELECT id FROM workspace WHERE id=1').get();
const setupFile=resolve(dataDir,'setup-token');
let setupToken='';
if(!initialized()){
 setupToken=process.env.TASKFLOW_SETUP_TOKEN || (existsSync(setupFile)?readFileSync(setupFile,'utf8').trim():token());
 if(setupToken.length<24)throw new Error('TASKFLOW_SETUP_TOKEN must contain at least 24 characters.');
 if(!existsSync(setupFile))writeFileSync(setupFile,setupToken,{mode:0o600,flag:'wx'});
 else if(readFileSync(setupFile,'utf8').trim()!==setupToken)writeFileSync(setupFile,setupToken,{mode:0o600});
 console.log('First-time setup: retrieve the setup token from '+setupFile+' (see README).');
}
export function transaction<T>(fn:()=>T):T{
 db.exec('BEGIN IMMEDIATE');
 try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}
}
export function readWorkspace(){
 const row=db.prepare('SELECT revision,data FROM workspace WHERE id=1').get() as {revision:number;data:string}|undefined;
 return row?{revision:row.revision,data:JSON.parse(row.data) as Workspace}:null;
}
export function writeWorkspace(data:Workspace,revision:number){
 return db.prepare('UPDATE workspace SET data=?,revision=revision+1 WHERE id=1 AND revision=?').run(JSON.stringify(data),revision).changes===1;
}
export function readShopping():ShopState{
 return JSON.parse((db.prepare('SELECT data FROM shopping WHERE id=1').get() as {data:string}).data);
}
export const writeShopping=(value:ShopState)=>db.prepare('UPDATE shopping SET data=? WHERE id=1').run(JSON.stringify(value));
export function shoppingView():Shoplist{
 const {shops,items,history}=readShopping();return {shops,items,history};
}
export function passwordHash(password:string){
 const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(password,salt,64).toString('hex');
}
export function verifyPassword(password:string,stored:string){
 const [salt,hash]=stored.split(':');if(!salt||!hash)return false;
 const computed=scryptSync(password,salt,64);
 return timingSafeEqual(computed,Buffer.from(hash,'hex'));
}
export function validatePassword(v:unknown):string{
 if(typeof v!=='string'||v.length<12||v.length>256)throw new Error('Use a password between 12 and 256 characters.');
 return v;
}
export function createOwner(input:{email:unknown;name:unknown;password:unknown;token:unknown}){
 if(initialized())throw new Error('Setup is already complete.');
 if(typeof input.token!=='string'||!same(input.token,setupToken))throw new Error('Invalid setup token.');
 const address=email(input.email),name=String(input.name||'').trim().slice(0,100),password=validatePassword(input.password);
 if(!validEmail(address)||!name)throw new Error('Enter a name and valid email address.');
 const id=crypto.randomUUID(),hash=passwordHash(password);
 transaction(()=>{
  if(initialized())throw new Error('Setup is already complete.');
  const initial:Workspace={buckets:[{id:'inbox',name:'Inbox',color:palette[0]}],people:[{email:address,name,bucketIds:[],joined:true,userId:id}],tasks:[],weights:defaultWeights};
  db.prepare('INSERT INTO users VALUES (?,?,?)').run(id,address,hash);
  db.prepare('INSERT INTO workspace VALUES (1,0,?)').run(JSON.stringify(initial));
 });
 setupToken='';try{unlinkSync(setupFile)}catch{}
 return id;
}
export function createInvite(address:string){
 const raw=token();
 db.prepare('INSERT INTO invitations(hash,email,expires) VALUES (?,?,?) ON CONFLICT(email) DO UPDATE SET hash=excluded.hash, expires=excluded.expires').run(sha(raw),address,Date.now()+7*86400000);
 return raw;
}
export function acceptInvite(raw:unknown,password:unknown){
 if(typeof raw!=='string'||raw.length>128)throw new Error('Invalid invitation.');
 const p=validatePassword(password);
 const invitation=db.prepare('SELECT email FROM invitations WHERE hash=? AND expires>?').get(sha(raw),Date.now()) as {email:string}|undefined;
 if(!invitation)throw new Error('Invalid or expired invitation.');
 const id=crypto.randomUUID(),hash=passwordHash(p);
 transaction(()=>{
  const row=readWorkspace();const person=row?.data.people.find(x=>x.email===invitation.email);
  if(!row||!person||person.userId)throw new Error('This invitation is no longer valid.');
  db.prepare('INSERT INTO users VALUES (?,?,?)').run(id,invitation.email,hash);
  person.userId=id;person.joined=true;
  if(!writeWorkspace(row.data,row.revision))throw new Error('Workspace changed. Try again.');
  db.prepare('DELETE FROM invitations WHERE email=?').run(invitation.email);
 });
 return id;
}
export function removeAccount(address:string){
 db.prepare('DELETE FROM invitations WHERE email=?').run(address);
 db.prepare('DELETE FROM users WHERE email=?').run(address);
}
export function sessionFor(id:string){
 const raw=token();
 db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
 db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(sha(raw),id,Date.now()+7*86400000);
 return raw;
}
export function currentUser(raw:string|undefined){
 if(!raw||raw.length>128)return undefined;
 return db.prepare('SELECT users.id AS userId, users.email FROM sessions JOIN users ON users.id=sessions.user_id WHERE hash=? AND expires>?').get(sha(raw),Date.now()) as {userId:string;email:string}|undefined;
}
export function revokeSession(raw:string|undefined){if(raw)db.prepare('DELETE FROM sessions WHERE hash=?').run(sha(raw))}
const dummyHash=passwordHash(token());
export function login(address:unknown,password:unknown){
 const e=email(address);
 if(typeof password!=='string'||password.length>256)throw new Error('Invalid email or password.');
 const u=db.prepare('SELECT id,password FROM users WHERE email=?').get(e) as {id:string;password:string}|undefined;
 const valid=verifyPassword(password,u?.password||dummyHash);
 if(!u||!valid)throw new Error('Invalid email or password.');
 return u.id;
}
