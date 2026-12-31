import {currentUser,readWorkspace,writeWorkspace,shoppingView,transaction,removeAccount,createInvite} from "./store";
import {shopAction} from "./shopping";
import {Workspace,Task,Person,View,defaultWeights,palette,uid,Status,Shoplist,ShoppingDependency,safeWebsite} from "../app/model";
const email=(s:unknown)=>String(s||"").trim().toLowerCase();
const fail=(message:string,status=400)=>Response.json({error:message},{status,headers:{"Cache-Control":"no-store"}});
const json=(v:unknown)=>Response.json(v,{headers:{"Cache-Control":"no-store"}});
const clip=(v:unknown,n:number)=>String(v||"").trim().slice(0,n);
const list=(v:unknown)=>Array.isArray(v)?[...new Set(v.filter(x=>typeof x==="string"))] as string[]:[];
const val=(v:unknown,min:number,max:number)=>Number.isInteger(Number(v))&&Number(v)>=min&&Number(v)<=max?Number(v):null;
function error(s:string):never{throw new Error(s)}
type User=NonNullable<ReturnType<typeof currentUser>>;
function load(user:User|undefined){
 if(!user)return {err:fail("Please sign in.",401)};
 const row=readWorkspace();
 if(!row)return {err:fail("Set up Taskflow first.",403)};
 const data=row.data;
 const me=data.people.find(p=>p.userId===user.userId);
 if(!me)return {err:fail("You do not have access to this dashboard.",403)};
 const owner=me===data.people[0];
 const allowed=(bucketId:string)=>owner||me!.bucketIds.includes(bucketId);
 return {row,data,me,owner,allowed};
}
function view(ctx:ReturnType<typeof load>):View{
 if(!ctx.data||!ctx.me||!ctx.row||!ctx.allowed)throw new Error("Not authorized");
 const {data,me,owner,allowed,row}=ctx;
 const buckets=data.buckets.filter(b=>allowed(b.id));
 const tasks=data.tasks.filter(t=>allowed(t.bucketId));
 const restricted:Record<string,boolean>={};
 for(const task of tasks)for(const id of task.prerequisites)if(!tasks.some(t=>t.id===id)){
   restricted[id]=data.tasks.find(t=>t.id===id)?.status==="done";
 }
 const people=owner?data.people:data.people.filter(p=>p.email===me.email||p.bucketIds.some(id=>allowed(id))||p===data.people[0]).map(p=>({...p,bucketIds:p.bucketIds.filter(id=>allowed(id))}));
 const safePerson=({userId,...p}:Person)=>p;
 const shopAccess=!!(owner||me.shopAccess);
 const links=tasks.flatMap(t=>t.shoppingPrerequisites||[]);
 let shoplist:Shoplist|null=null,shopError="";
 const shoppingStatus:Record<string,boolean>={};
 const shoppingPurchased:Record<string,boolean>={};
 if(shopAccess||links.length){
   try{ const snapshot=shoppingView(); for(const p of links){const item=snapshot.items.find(i=>i.id===p.id);shoppingStatus[p.id]=!item;shoppingPurchased[p.id]=item?.bought===true;} if(shopAccess)shoplist=snapshot; }
   catch{ shopError="Shoplist could not sync. Linked tasks remain blocked until it reconnects."; }
 }
 return {buckets,tasks,people:people.map(safePerson),weights:data.weights,owner:!!owner,me:safePerson(me),revision:row.revision,restricted,shopAccess,shoplist,shoppingStatus,shoppingPurchased,shopError};
}
export function getWorkspace(user:User|undefined){
 try{const ctx=load(user);if(ctx.err)return ctx.err;return json(view(ctx));}catch{ return fail("Unable to load the workspace.",500)}
}
export function postWorkspace(user:User|undefined,b:Record<string,any>){
 try{return transaction(()=>{
 const ctx=load(user);if(ctx.err)return ctx.err;
 const {data,owner,allowed,me,row}=ctx;
 if(!data||!allowed||!me||!row)return fail("Not authorized.",403);
 if(!b||typeof b!=="object"||Array.isArray(b))return fail("Invalid request.");
 const shopAccess=!!(owner||me.shopAccess);
 if(b.action==="shopping"){
   if(!shopAccess)return fail("You do not have access to Shoplist.",403);
   const action=b.itemAction;
   if(!action||!["shop","add","buy","unbuy","arrive","buyAndArrive","restore"].includes(action.type))return fail("Invalid shopping action.");
   return json(shopAction(action));
 }
 if(b.action==="invite"){
   if(!owner)return fail("Only the owner can create invitations.",403);
   const p=data.people.find(p=>p.email===email(b.email));
   if(!p||p.userId)return fail("Only invited people who have not joined can receive a new invitation.");
   return json({token:createInvite(p.email)});
 }
 if(b.revision!==row.revision)return fail("The dashboard changed. Refresh and try again.",409);
 let removedEmail="";
 const findTask=(id:string)=>{const t=data.tasks.find(t=>t.id===id);if(!t||!allowed(t.bucketId))error("Task not found or access denied.");return t!};
 const requireOwner=()=>{if(!owner)error("Only the dashboard owner can manage access and settings.")};
 const bucketExists=(id:string)=>data.buckets.some(x=>x.id===id);
 const validAssignment=(assignee:string,bucketId:string)=>!assignee||data.people.some(p=>p.email===assignee&&(p===data.people[0]||p.bucketIds.includes(bucketId)));
 const oldTask=(id:string)=>data.tasks.find(t=>t.id===id);
 switch(b.action){
 case "saveTask":{
   const old=b.id?findTask(b.id):null;
   let bucketId=clip(b.bucketId,100);
   // Create the bucket and its task in the same workspace revision. Validation
   // failures roll back both, and new buckets are still owner-only by default.
   if(b.newBucket!==undefined&&b.newBucket!==null){
     requireOwner();
     if(typeof b.newBucket!=="object"||Array.isArray(b.newBucket)||typeof b.newBucket.name!=="string")error("Enter a bucket name.");
     const name=b.newBucket.name.trim();
     if(!name||name.length>60)error("Enter a bucket name (up to 60 characters).");
     if(data.buckets.some(x=>x.name.toLowerCase()===name.toLowerCase()))error("A bucket with that name already exists.");
     const color=palette.includes(b.newBucket.color)?b.newBucket.color:palette[0];
     bucketId=uid();
     data.buckets.push({id:bucketId,name,color});
   }
   if(!bucketExists(bucketId)||!allowed(bucketId))error("You cannot access that bucket.");
   const title=clip(b.title,200),notes=clip(b.notes,5000),assignee=email(b.assignee);
   const priority=val(b.priority,1,5),importance=val(b.importance,1,5),minutes=val(b.minutes,1,100800);
   if(!title||priority===null||importance===null||minutes===null)error("Enter a title, valid ratings and a positive estimate.");
   if(!validAssignment(assignee,bucketId))error("The assignee must have access to this bucket.");
   const due=clip(b.due,10);
   if(due&&(!/^\d{4}-\d{2}-\d{2}$/.test(due)||!Number.isFinite(Date.parse(due))||new Date(due).toISOString().slice(0,10)!==due))error("Enter a valid due date.");
   const id=old?.id||uid();
   const prerequisites=list(b.prerequisites);
   // Invisible existing dependencies cannot be removed or newly added by a member.
   if(old&&!owner)for(const pid of old.prerequisites){const p=oldTask(pid);if(p&&!allowed(p.bucketId)&&!prerequisites.includes(pid))prerequisites.push(pid)}
   for(const pid of prerequisites){const p=oldTask(pid);if(!p||pid===id||(!allowed(p.bucketId)&&!old?.prerequisites.includes(pid)))error("Invalid prerequisite.");
    const seen=new Set<string>();
    function reaches(k:string):boolean{if(k===id)return true;if(seen.has(k))return false;seen.add(k);return (oldTask(k)?.prerequisites||[]).some(reaches)}
    if(reaches(pid))error("That would create a circular prerequisite.");
   }
   const priorShopping=old?.shoppingPrerequisites||[];
   const requestedShopping=Array.isArray(b.shoppingPrerequisites)?list(b.shoppingPrerequisites.map((p:any)=>p?.id)):priorShopping.map(p=>p.id);
   const shoppingPrerequisites:ShoppingDependency[]=[];
   let shoppingSnapshot:Shoplist|undefined;
   const snapshot=()=>shoppingSnapshot??=shoppingView();
   if(!shopAccess){
     if(requestedShopping.some(pid=>!priorShopping.some(p=>p.id===pid)))error("You do not have access to add shopping prerequisites.");
     shoppingPrerequisites.push(...priorShopping);
   }else{
     for(const pid of requestedShopping){
       const existing=priorShopping.find(p=>p.id===pid);
       if(existing){shoppingPrerequisites.push(existing);continue;}
       const current=snapshot(),item=current.items.find(i=>i.id===pid);
       if(!item)error("That shopping item is no longer on the list. Refresh and select an available item.");
       shoppingPrerequisites.push({id:item!.id,name:item!.name,shopName:current.shops.find(s=>s.id===item!.shop)?.name||"Any shop",url:safeWebsite(item!.url)});
     }
   }
   const status:Status=b.status||old?.status||"todo";
   if(!["todo","inprogress","done"].includes(status))error("Invalid status.");
   if(status!=="todo"&&prerequisites.some(pid=>oldTask(pid)?.status!=="done"))error("Complete every prerequisite before starting or completing this task.");
   if(status!=="todo"&&shoppingPrerequisites.length){
     const current=snapshot();
     if(shoppingPrerequisites.some(p=>current.items.some(i=>i.id===p.id)))error("Every required shopping item must arrive before starting or completing this task.");
   }
   if(old?.status==="done"&&status!=="done"&&data.tasks.some(x=>x.status!=="todo"&&x.prerequisites.includes(id)))error("Reopen dependent tasks first.");
   const task:Task={id,title,notes,bucketId,priority:priority!,importance:importance!,minutes:minutes!,due,assignee,prerequisites,shoppingPrerequisites,status,created:old?.created||Date.now()};
   if(old)data.tasks=data.tasks.map(t=>t.id===id?task:t);else data.tasks.push(task);break;
 }
 case "status":{
   const t=findTask(b.id);const status=b.status;
   if(!["todo","inprogress","done"].includes(status))error("Invalid status.");
   if(status!=="todo"&&t.prerequisites.some(id=>oldTask(id)?.status!=="done"))error("Complete the prerequisites first.");
   if(status!=="todo"&&t.shoppingPrerequisites?.length){
     const current=shoppingView();
     if(t.shoppingPrerequisites.some(p=>current.items.some(i=>i.id===p.id)))error("Wait until the required shopping items arrive.");
   }
   if(t.status==="done"&&status!=="done"&&data.tasks.some(x=>x.status!=="todo"&&x.prerequisites.includes(t.id)))error("Reopen dependent tasks first.");
   t.status=status;break;
 }
 case "deleteTask":{
   const t=findTask(b.id);
   if(data.tasks.some(x=>x.prerequisites.includes(t.id)))error("Remove this task from its dependent tasks before deleting it.");
   data.tasks=data.tasks.filter(x=>x.id!==t.id);break;
 }
 case "saveBucket":{
   requireOwner();const name=clip(b.name,60),color=palette.includes(b.color)?b.color:palette[0];
   if(!name)error("Enter a bucket name.");if(data.buckets.some(x=>x.name.toLowerCase()===name.toLowerCase()&&x.id!==b.id))error("A bucket with that name already exists.");
   if(b.id){const bucket=data.buckets.find(x=>x.id===b.id);if(!bucket)error("Bucket not found.");bucket!.name=name;bucket!.color=color}
   else data.buckets.push({id:uid(),name,color});break;
 }
 case "deleteBucket":{
   requireOwner();if(data.tasks.some(t=>t.bucketId===b.id))error("Move or delete the tasks in this bucket first.");
   if(data.buckets.length<=1)error("Keep at least one bucket.");
   data.buckets=data.buckets.filter(x=>x.id!==b.id);for(const p of data.people)p.bucketIds=p.bucketIds.filter(id=>id!==b.id);break;
 }
 case "savePerson":{
   requireOwner();const e=email(b.email);const name=clip(b.name,100)||e.split("@")[0];const ids=list(b.bucketIds);
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)||e.length>254)error("Enter a valid email address.");
   if(e===data.people[0].email)error("The owner always has access.");
   if(ids.some(id=>!bucketExists(id)))error("Invalid bucket access.");
   const p=data.people.find(x=>x.email===e);
   if(p){p.name=name;p.bucketIds=ids;p.shopAccess=b.shopAccess===true;}else data.people.push({email:e,name,bucketIds:ids,shopAccess:b.shopAccess===true});
   for(const t of data.tasks)if(t.assignee===e&&!ids.includes(t.bucketId))t.assignee="";
   break;
 }
 case "removePerson":{
   requireOwner();const e=email(b.email);if(e===data.people[0].email)error("The owner cannot be removed.");
   removedEmail=e;data.people=data.people.filter(p=>p.email!==e);for(const t of data.tasks)if(t.assignee===e)t.assignee="";break;
 }
 case "weights":{
   requireOwner();const keys=["priority","importance","urgency","effort"] as const;
   const vals=keys.map(k=>val(b.weights?.[k],0,100));if(vals.some(x=>x===null)||!vals.some(x=>x))error("Enter non-negative weights with at least one positive value.");
   data.weights=Object.fromEntries(keys.map((k,i)=>[k,vals[i]])) as Workspace["weights"];break;
 }
 default:error("Unknown action.");
 }
 if(!writeWorkspace(data,row.revision))throw new Error("The dashboard changed. Refresh and try again.");
 if(removedEmail)removeAccount(removedEmail);
 return json({ok:true});
 });}catch(e){return fail(e instanceof Error?e.message:"Unable to save.")}
}
