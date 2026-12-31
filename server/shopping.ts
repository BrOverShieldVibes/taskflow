import { safeWebsite, uid, type ShoppingItem } from '../app/model';
import { readShopping, writeShopping, readWorkspace, shoppingView } from './store';
const clean=(value:unknown,max:number)=>typeof value==='string'?value.trim().replace(/\s+/g,' ').slice(0,max):'';
function bad(message:string):never{throw new Error(message)}
export function shopAction(action:any){
 if(!action||typeof action!=='object')bad('Invalid shopping action.');
 const state=readShopping();
 const item=state.items.find(i=>i.id===action.id);
 const shop=(id:unknown)=>state.shops.some(s=>s.id===id);
 const name=clean(action.name,100);
 const id=typeof action.id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(action.id)?action.id:uid();
 const duplicate=(n:string,s:string)=>state.items.find(i=>i.shop===s&&i.name.toLowerCase()===n.toLowerCase());
 switch(action.type){
 case 'shop':{
  const n=clean(action.name,60);
  if(!n||n.toLowerCase()==='all shops')bad('Enter a valid shop name.');
  if(state.shops.some(s=>s.name.toLowerCase()===n.toLowerCase()))break;
  if(id==='all'||shop(id))bad('Invalid shop ID.');
  state.shops.push({id,name:n});break;
 }
 case 'add':{
  if(!name||!shop(action.shop))bad('Enter a name and valid shop.');
  const url=safeWebsite(action.url);
  if(action.url&&!url)bad('Enter a valid HTTP or HTTPS URL.');
  if(duplicate(name,action.shop))break;
  if(item||state.arrivals.some(i=>i.id===id))bad('Invalid item ID.');
  state.items.push({id,name,shop:action.shop,url,bought:false});break;
 }
 case 'buy':
  if(!item)bad('Item no longer exists.');item!.bought=true;break;
 case 'unbuy':
  if(!item)bad('Item no longer exists.');item!.bought=false;break;
 case 'arrive':case 'buyAndArrive':{
  if(!item)bad('Item no longer exists.');
  if(action.type==='arrive'&&!item!.bought)bad('Mark the item bought first.');
  state.items=state.items.filter(i=>i.id!==item!.id);
  state.arrivals.push({...item!});
  state.history=[{name:item!.name,shop:item!.shop,url:item!.url},...state.history.filter(i=>i.shop!==item!.shop||i.name.toLowerCase()!==item!.name.toLowerCase())].slice(0,500);
  break;
 }
 case 'restore':{
  const arrived=state.arrivals.find(i=>i.id===action.id);
  if(!arrived||item)bad('This item cannot be restored.');
  if(duplicate(arrived!.name,arrived!.shop))bad('An equivalent item is already on the list.');
  if(readWorkspace()?.data.tasks.some(t=>t.status!=='todo'&&t.shoppingPrerequisites?.some(p=>p.id===arrived!.id)))bad('Reopen dependent tasks before restoring this item.');
  state.arrivals=state.arrivals.filter(i=>i.id!==arrived!.id);
  state.items.push({...arrived!});break;
 }
 default:bad('Invalid shopping action.');
 }
 writeShopping(state);
 return shoppingView();
}
