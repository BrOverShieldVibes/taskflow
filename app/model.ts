export type Bucket = {id:string;name:string;color:string};
export type Person = {email:string;name:string;bucketIds:string[];joined?:boolean;userId?:string;shopAccess?:boolean};
export type Status = "todo"|"inprogress"|"done";
export type Shop = {id:string;name:string};
export type ShoppingItem = {id:string;name:string;shop:string;url?:string;bought?:boolean};
export type ShoppingDependency = {id:string;name:string;shopName:string;url?:string};
export type Shoplist = {shops:Shop[];items:ShoppingItem[];history:{name:string;shop:string;url?:string}[]};
export type Task = {id:string;title:string;notes:string;bucketId:string;priority:number;importance:number;minutes:number;due:string;assignee:string;prerequisites:string[];shoppingPrerequisites?:ShoppingDependency[];status:Status;created:number};
export type Weight = {priority:number;importance:number;urgency:number;effort:number};
export type Workspace = {buckets:Bucket[];people:Person[];tasks:Task[];weights:Weight};
export type View = Workspace & {owner:boolean;me:Person;revision:number;restricted:Record<string,boolean>;shopAccess:boolean;shoplist:Shoplist|null;shoppingStatus:Record<string,boolean>;shoppingPurchased?:Record<string,boolean>;shopError:string};
export const defaultWeights:Weight={priority:20,importance:35,urgency:35,effort:10};
export const levels=["Very low","Low","Medium","High","Critical"];
export const palette=["#3F8273","#6574B5","#B58548","#B66572","#6490A8","#8875AC","#748459"];
export const uid=()=>typeof crypto.randomUUID==="function"?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");
export function daysUntil(due:string,today=new Date()):number|null {
  if(!due)return null;
  const parts=due.split("-").map(Number);
  const end=Date.UTC(parts[0],parts[1]-1,parts[2]);
  const start=Date.UTC(today.getFullYear(),today.getMonth(),today.getDate());
  return Math.round((end-start)/86400000);
}
export function score(t:Task,w:Weight,today=new Date()){
  const days=daysUntil(t.due,today);
  const urgency=days===null?0:days<=0?1:Math.max(0,1-days/30);
  const effort=1/(1+t.minutes/120);
  const total=w.priority+w.importance+w.urgency+w.effort;
  return total?Math.round(100*(w.priority*t.priority/5+w.importance*t.importance/5+w.urgency*urgency+w.effort*effort)/total):0;
}
export function blocked(t:Task,tasks:Task[],restricted:Record<string,boolean>={},shoppingStatus:Record<string,boolean>={}){
  return (t.shoppingPrerequisites||[]).some(p=>shoppingStatus[p.id]!==true)||t.prerequisites.some(id=>{const p=tasks.find(x=>x.id===id);return p?p.status!=="done":restricted[id]!==true});
}
export const formatMinutes=(n:number)=>n<60?n+"m":Math.floor(n/60)+"h"+(n%60?" "+n%60+"m":"");
export function dateLabel(date:string){if(!date)return "No due date";const [y,m,d]=date.split("-").map(Number);return new Date(y,m-1,d).toLocaleDateString(undefined,{month:"short",day:"numeric",...(y!==new Date().getFullYear()?{year:"numeric"}:{})})}
export const initials=(s:string)=>s.trim().split(/[\s@._-]+/).filter(Boolean).slice(0,2).map(x=>x[0].toUpperCase()).join("")||"?";

export function safeWebsite(value:unknown):string|undefined {
 if(typeof value!=="string"||!value.trim()||value.length>2048)return;
 try{const url=new URL(value.trim());if(/^https?:$/.test(url.protocol)&&!url.username&&!url.password&&url.href.length<=2048)return url.href}catch{}
}
