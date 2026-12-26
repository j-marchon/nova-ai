const { contextBridge } = require('electron');
let confirm;
const calls = [];
let autostartOn = false;
let trayOn = true;
let browserExe = '';
let state = { running:false, starting:false, skin:'nova', requests:0, active:0,
 subscriptions:[{id:'antigravity',name:'Google Antigravity',connected:false,reserves:0},{id:'claude',name:'Claude',connected:false},{id:'test',name:'Test subscription',connected:true},{id:'hoplite',name:'Hoplite',connected:false}],
 pending:[{id:'phone',name:'Nova mobile',code:'123456',address:'192.168.1.3',origin:'capacitor://localhost',status:'pending'},{id:'page',name:'Nova',code:'654321',address:'localhost',origin:'https://evil.example',status:'pending'}], sessions:[], blocked:[] };
contextBridge.exposeInMainWorld('bridge', {
 info:async()=>state,
 start:async()=>{state={...state,running:true,startedAt:Date.now()};return state;},
 stop:async()=>{state={...state,running:false};return state;},
 signin:async (id,opts)=>{calls.push(['signin',id,...(opts?[opts]:[])]);
  /* Hoplite: asks before installing, then shows its approval page and code */
  if(id==='hoplite')state.subscriptions=state.subscriptions.map(p=>p.id!=='hoplite'?p:{...p,flow:opts?.consent?{status:'pending',message:'Approve the sign-in in the browser.',url:'https://hoplite.sh/device?user_code=ABCD1234',code:'ABCD1234'}:{status:'consent',message:'The Bridge will install Hoplite in WSL.'}});
  return {};},
 connectForTest:id=>{state.subscriptions=state.subscriptions.map(p=>p.id===id?{...p,connected:true,flow:null,accounts:['mara@example.com','<b>second@example.com</b>']}:p);},
 signout:async id=>{state.subscriptions=state.subscriptions.map(p=>p.id===id?{...p,connected:false}:p);return {};},
 device:async(id,action)=>{
  calls.push([action,id]);
  if(action==='approve'){const d=state.pending.find(p=>p.id===id);state.pending=state.pending.filter(p=>p.id!==id);state.sessions=[{id,name:d.name,address:d.address,active:true,requests:3,lastSeen:Date.now()}];}
  if(action==='reject')state.pending=state.pending.filter(p=>p.id!==id);
  if(action==='block'){const d=state.sessions.find(p=>p.id===id);state.sessions=state.sessions.filter(p=>p.id!==id);state.blocked=[{id,name:d.name,address:d.address}];}
  if(action==='unblock')state.blocked=state.blocked.filter(p=>p.id!==id);
  return state;},
 window:async a=>{calls.push(['window',a]);},
 browser:async exe=>{if(typeof exe==='string'){calls.push(['browser',exe]);browserExe=exe;}return {list:[{name:'Firefox',exe:'C:\\ff\\firefox.exe'},{name:'Brave',exe:'C:\\b\\brave.exe'}],chosen:browserExe};},
 tray:async on=>{if(typeof on==='boolean'){calls.push(['tray',on]);trayOn=on;}return trayOn;},
 autostart:async on=>{if(typeof on==='boolean'){calls.push(['autostart',on]);autostartOn=on;}return autostartOn;},
 closeConfirmed:async()=>{}, onConfirmClose:fn=>{confirm=fn;},
 confirmForTest:()=>confirm(state), callsForTest:()=>calls, setSkinForTest:(s,theme)=>{state={...state,skin:s,theme};}
});
