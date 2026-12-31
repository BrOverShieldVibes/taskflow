import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Check,Lock} from 'lucide-react';
import Dashboard from './dashboard';

type AuthStatus={initialized:boolean;signedIn:boolean};
function App(){
 const [status,setStatus]=useState<AuthStatus|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[email,setEmail]=useState(''),[name,setName]=useState(''),[password,setPassword]=useState(''),[setup,setSetup]=useState('');
 const [invite,setInvite]=useState(()=>new URLSearchParams(location.hash.slice(1)).get('invite')||'');
 async function refresh(){
  try{
   const response=await fetch('/api/auth/status',{cache:'no-store'});
   if(!response.ok)throw new Error('Unable to connect to Taskflow.');
   setStatus(await response.json());
  }catch(e){setError(e instanceof Error?e.message:'Server unavailable.');}
 }
 useEffect(()=>{void refresh()},[]);
 async function submit(e:React.FormEvent){
  e.preventDefault();if(busy||!status)return;
  setBusy(true);setError('');
  try{
   const mode=!status.initialized?'setup':invite?'accept':'login';
   const res=await fetch('/api/auth/'+mode,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,name,password,token:mode==='setup'?setup:invite})});
   const result=await res.json();
   if(!res.ok)throw new Error(result.error||'Unable to sign in.');
   setPassword('');setSetup('');setInvite('');history.replaceState(null,'',location.pathname);
   await refresh();
  }catch(e){setError(e instanceof Error?e.message:'Authentication failed.');}finally{setBusy(false)}
 }
 if(status?.signedIn)return <Dashboard/>;
 const initializing=status&&!status.initialized;
 return <main className="auth-shell"><section className="auth-card">
  <div className="brand-mark"><Check size={25} strokeWidth={3}/></div>
  <h1>taskflow<span>.</span></h1>
  {!status?<><p>{error||'Connecting to your workspace…'}</p>{error?<button className="btn outline" onClick={()=>{setError('');refresh()}}>Retry</button>:<span className="spinner"/>}</>:<>
   <h2>{initializing?'Set up your workspace':invite?'Accept your invitation':'Sign in'}</h2>
   <p>{initializing?'Create the owner account using the setup token from your server.':invite?'Choose a password to join the shared workspace.':'Your work, in order.'}</p>
   <form onSubmit={submit} className="auth-form">
    {initializing&&<><label className="field"><span>Setup token</span><input required type="password" autoComplete="off" value={setup} onChange={e=>setSetup(e.target.value)}/></label><label className="field"><span>Your name</span><input required maxLength={100} autoComplete="name" value={name} onChange={e=>setName(e.target.value)}/></label></>}
    {(initializing||!invite)&&<label className="field"><span>Email address</span><input type="email" required maxLength={254} autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)}/></label>}
    <label className="field"><span>Password</span><input type="password" required minLength={initializing||invite?12:1} maxLength={256} autoComplete={initializing||invite?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)}/>{(initializing||invite)&&<small>At least 12 characters.</small>}</label>
    {error&&<div className="form-error" role="alert">{error}</div>}
    <button disabled={busy} className="btn primary" type="submit">{busy?'Please wait…':initializing?'Create workspace':invite?'Join workspace':'Sign in'}</button>
    {!initializing&&invite&&<button type="button" className="btn outline" onClick={()=>{setInvite('');setError('');history.replaceState(null,'',location.pathname)}}>Back to sign in</button>}
   </form>
   {!initializing&&!invite&&<div className="auth-note"><Lock size={15}/> New members need an invitation from the workspace owner.</div>}
  </>}
 </section></main>
}
createRoot(document.getElementById('root')!).render(<App/>);
