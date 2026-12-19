export const guestHtml = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Guest invitation · Bitterbot Circles</title><link rel="stylesheet" href="/guest.css"><script src="/guest.js" defer></script></head>
<body><main><header><i aria-hidden="true"></i>Bitterbot <span>Circles</span></header>
<section><div class="tag">GUEST INVITATION</div><h1 tabindex="-1" id="title">Checking invitation…</h1>
<p id="detail" aria-live="polite"></p><div id="content"></div>
<p role="alert" id="error"></p><div id="actions"></div></section>
<footer>No account or AI required. Only this question is shared with you.</footer></main></body></html>`;

export const guestCss = `
*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at 78% 5%,#e9e6ff,transparent 54%),#f6f7fc;color:#192042;font:16px/1.48 system-ui,sans-serif}
main{max-width:520px;margin:auto;padding:clamp(12px,4vw,24px);overflow-wrap:anywhere}header{display:flex;align-items:center;gap:6px;font-weight:750;margin:clamp(12px,6vh,68px) 0 22px}
i{position:relative;display:block;width:23px;height:23px;border:4px solid #5143da;border-radius:50%;margin:0 12px 0 0}i:after{content:'';position:absolute;inset:0;width:15px;height:15px;border:4px solid #8174fa;border-radius:50%;transform:translate(4px,-4px)}
header span{color:#686985;font-weight:480}section{padding:clamp(18px,5vw,32px);border-radius:24px;background:white;box-shadow:0 16px 60px #25306710;border:1px solid #e2e3ef}
h1{font-size:clamp(23px,5vw,30px);letter-spacing:-.03em;line-height:1.18;margin:13px 0}h1:focus{outline:none}.tag{color:#5646df;font-weight:700;letter-spacing:.12em;font-size:11px}
p,small,footer{color:#505878}small{display:block;font-size:14px;margin:12px 0}footer{text-align:center;font-size:13px;margin:18px}#error{color:#ac2929;font-size:14px}
button,input{font:inherit}input[type=text]{width:100%;padding:11px;border-radius:12px;border:1px solid #bfc3d6;margin-top:6px;display:block}fieldset{border:0;padding:0;margin:16px 0;min-width:0}legend{font-weight:600;margin-bottom:5px}
fieldset label{display:flex;align-items:center;gap:10px;margin:7px 0;min-height:48px;border:1px solid #d5d9e8;border-radius:13px;padding:10px;cursor:pointer}
input[type=radio]{accent-color:#5441de;min-width:18px;height:18px}label:has(:checked){border-color:#5744e8;background:#f3f2ff;color:#382cae}
button{width:100%;margin-top:6px;min-height:46px;border-radius:13px;border:0;padding:10px 12px;font-weight:620;background:#5543df;color:white;cursor:pointer}
button.secondary{color:#464b6b;background:transparent}button:disabled{opacity:.6;cursor:wait}button:focus-visible,input:focus-visible{outline:3px solid #138278;outline-offset:3px}
@media(prefers-color-scheme:dark){body{background:#151729;color:#f4f5ff}section{background:#20243a;border-color:#363953}p,small,footer,header span,button.secondary{color:#c6cce5}.tag{color:#baafff}#error{color:#ffb3b3}fieldset label{border-color:#535879}}`;

export const guestClient = String.raw`
"use strict";
const el=id=>document.getElementById(id);
const enc=new TextEncoder();
const decode=s=>Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),c=>c.charCodeAt(0));
const encode=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
let session,token="",timer,busy=false,storage;
function add(parent,kind,text){
 const n=document.createElement(kind);
 n.textContent=text;parent.append(n);return n;
}
function screen(title,detail){
 clearTimeout(timer);
 el("title").textContent=title;el("detail").textContent=detail;
 for(const id of ["content","error","actions"])el(id).replaceChildren();
 el("title").focus();
}
function button(label,action,secondary=false){
 const b=add(el("actions"),"button",label);
 if(secondary)b.className="secondary";
 b.onclick=action;return b;
}
function database(){
 if(!storage)storage=new Promise((resolve,reject)=>{
  const req=indexedDB.open("bitterbot-guest-v1",1);
  req.onupgradeneeded=()=>req.result.createObjectStore("claims");
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
 });
 return storage;
}
async function saved(op,id,value){
 const db=await database();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction("claims",op==="get"?"readonly":"readwrite");
  const store=tx.objectStore("claims");
  const q=op==="put"?store.put(value,id):store[op](id);
  tx.oncomplete=()=>resolve(q.result);
  tx.onabort=()=>reject(tx.error);
 });
}
async function leave(){
 clearTimeout(timer);
 if(session)try{await saved("delete",session.id)}catch{el("error").textContent="Clear this site’s storage to forget this session.";return}
 history.replaceState(null,"","/");session=null;token="";
 screen("You can close this page.","Nothing else will be sent from this device.");
}
function end(){button("Forget this device",leave,true)}
async function valid(key,signature,text){
 const bytes=Uint8Array.from(key.match(/../g),x=>parseInt(x,16));
 const k=await crypto.subtle.importKey("raw",bytes,"Ed25519",false,["verify"]);
 return crypto.subtle.verify("Ed25519",k,decode(signature),enc.encode(text));
}
async function call(op,fields={}){
 if(busy)return;
 busy=true;
 const buttons=Array.from(document.querySelectorAll("button"));
 buttons.forEach(b=>b.disabled=true);
 el("error").textContent="";
 const current=session;
 try{
  if(!session.browser){
   const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},false,["sign","verify"]);
   session.browser=encode(await crypto.subtle.exportKey("spki",pair.publicKey));
   session.key=pair.privateKey;
  }
  if(op==="answer")session.pending=fields;
  if(op!=="status")await saved("put",session.id,session);
  const {id,key,browser}=session;
  const stamp=Date.now();
  const payload=JSON.stringify(["circles.guest.1",op,id,stamp,fields.binding||"",fields.choice??-2,fields.name||""]);
  const signature=encode(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key,enc.encode(payload)));
  const response=await fetch("/"+op,{method:"POST",headers:{"Content-Type":"application/json"},credentials:"omit",cache:"no-store",
    body:JSON.stringify({id,browser,stamp,signature,...fields,token:op==="claim"?token:undefined}),signal:AbortSignal.timeout(20000)});
  if(session!==current)return;
  if(response.status===409){
   screen("This link is unavailable","It may be used, expired, revoked, or the question or audience has changed. Check with the host for a fresh link.");end();return;
  }
  if(!response.ok)throw Error("unavailable");
  const data=await response.json();
  if(op==="claim"){
    history.replaceState(null,"","/#resume."+id);token="";
  }
  if(data.state==="waiting"){
    if(!el("reference")){
     screen("Waiting for your host","Share this reference directly with your host so they can confirm it’s you. Keep this page open.");
     add(el("content"),"h2",data.reference).id="reference";
     button("Check again",()=>call("status"));end();
    }
    timer=setTimeout(()=>call("status"),5000);
  }else if(data.state==="received"){
    if(!await valid(session.host,data.receipt,"cg-receipt."+JSON.stringify([id,data.at])))throw Error("receipt");
    delete session.pending;await saved("put",id,session);
    screen("Received by host","Your response is recorded separately from member votes. You can close this page.");
    add(el("content"),"small","Verified receipt · "+id.slice(-8)+" · "+new Date(data.at).toLocaleString());end();
  }else if(data.state==="ready")question(data);
  else throw Error("unavailable");
 }catch(err){
  el("error").textContent=err.name==="QuotaExceededError"||err.name==="SecurityError"?"Allow site storage or open this link in your browser.": "Couldn’t confirm with the host. Check your connection and try again. Retries won’t add a second answer.";
 }finally{busy=false;buttons.forEach(b=>b.disabled=false)}
}
function question(d){
 screen(d.question,"Your answer or pass will be visible to "+d.count+(d.count===1?" circle member.":" circle members.")+" They can keep a copy.");
 const content=el("content"), group=add(content,"fieldset","");
 add(group,"legend","Choose one");
 const prior=session.pending?.binding===d.binding?session.pending:null;
 for(const [i,text] of [...d.options,"Pass on this question"].entries()){
  const label=add(group,"label",""),r=add(label,"input","");
  r.type="radio";r.name="choice";r.value=String(i===d.options.length?-1:i);
  r.checked=prior?.choice===Number(r.value);add(label,"span",text);
 }
 const field=add(content,"label","Display name (optional)"),name=add(field,"input","");
 name.type="text";name.placeholder="Guest";name.autocomplete="off";name.maxLength=40;name.value=prior?.name||"";
 add(content,"small","Your name is self-reported. You won’t join the circle. Passing tells members you chose to pass.");
 const submit=button("Send answer",()=>{
  const choice=group.querySelector(":checked");
  if(!choice){el("error").textContent="Choose an option or pass.";return}
  const value=name.value.trim();
  if(/[\p{Cc}\p{Cf}]/u.test(value)){el("error").textContent="Use a simple display name.";return}
  call("answer",{choice:Number(choice.value),name:value,binding:d.binding});
 });
 function label(){submit.textContent=group.querySelector(":checked")?.value==="-1"?"Send pass":"Send answer"}
 group.onchange=label;label();button("Leave without responding",leave,true);
}
async function start(){
 try{
  const raw=location.hash.slice(1);
  if(!crypto.subtle)throw Error("browser");
  if(/^resume\.[a-f0-9]{32}$/.test(raw)){
    session=await saved("get",raw.slice(7));
    if(!session)throw Error("link");
    screen("Checking your response","Reconnecting to your host…");
    button("Check again",()=>call("status"));end();await call("status");return;
  }
  if(raw.length>2048||!/^cg1\.[\w-]+\.[\w-]+$/.test(raw))throw Error("link");
  const [,body,sig]=raw.split(".");
  const info=JSON.parse(new TextDecoder().decode(decode(body)));
  if(!await valid(info.key,sig,"cg1."+body)||info.origin!==location.origin||!/^([a-f0-9]{32})$/.test(info.id))throw Error("link");
  if(info.expires<=Date.now()){screen("This invitation expired","Ask the host for a new link.");return}
  token=raw;
  session=await saved("get",info.id)||{id:info.id,host:info.key};
  screen(info.inviter+" invited you","Answer one question for "+info.count+(info.count===1?" circle member.":" circle members.")+" You won’t share your contacts or join a group.");
  add(el("content"),"small","Signature checked · "+info.key.slice(-10)+" · The name is supplied by the host. Only continue if you recognize the sender.");
  add(el("content"),"small","Expires "+new Date(info.expires).toLocaleString()+". "+(info.approval?"Your host will confirm access before you see the question.":"The first person to claim this link can respond."));
  button(info.approval?"Request access":"Answer here",()=>call("claim"));button("Leave",leave,true);
 }catch(err){
  screen("Couldn’t verify this invitation",err.message==="link"?"Please request a fresh link from your host.":"Open the full link in an updated browser with site storage enabled.");
 }
}
window.addEventListener("hashchange",()=>location.reload());
start();
`;
