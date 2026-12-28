import { getStore } from "@netlify/blobs";
const CAPS={big:250000,small:2500000}, SAFE=0.9, MAXOUT=8000;
const MODELS={
 small:["gpt-5.6-terra","gpt-5.6-luna","gpt-5.4-mini-2026-03-17","gpt-5.4-nano-2026-03-17","gpt-4.1-mini-2025-04-14"],
 big:["gpt-6.1-sol","gpt-6-astra","gpt-6-sol","gpt-6-luna","gpt-5.6-sol","gpt-5.4-2026-03-05","gpt-4.1-2025-04-14"]};
const RULES=`You help the owner find clients: lead research from supplied material, scripts, templates, outreach strategy, content plans. Be realistic about the target market, challenge weak ideas, and never invent contacts, facts or results. You cannot browse; say when information is missing. When asked for a file, output each one as a fenced block whose info string is file:name.ext (md, html, csv or txt), using four backticks as the fence. Always give the full updated file when revising.`;
const json=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json"}});
export default async (req)=>{
 const pass=Netlify.env.get("APP_PASSWORD");
 if(!pass||req.headers.get("x-pass")!==pass) return json({error:"Wrong password"},401);
 const store=getStore({name:"tokens",consistency:"strong"});
 const day=new Date().toISOString().slice(0,10);
 const read=async()=>(await store.get(day,{type:"json"}))||{big:0,small:0};
 if(req.method==="GET") return json({used:await read(),caps:CAPS,safe:SAFE,models:MODELS});
 const {model,input,profile}=await req.json();
 const group=Object.keys(MODELS).find(g=>MODELS[g].includes(model));
 if(!group) return json({error:"That model is not on the free list"},400);
 const call=(path,body)=>fetch("https://api.openai.com/v1/responses"+path,{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+Netlify.env.get("MY_OPENAI_KEY")},body:JSON.stringify(body)});
 const base={model,input,instructions:RULES+"\nBusiness profile: "+(profile||"not given")};
 const c=await call("/input_tokens",base), cj=await c.json();
 if(!c.ok) return json({error:cj.error?.message||"Token count failed"},c.status);
 const used=await read(), room=Math.floor(CAPS[group]*SAFE)-used[group]-cj.input_tokens;
 if(room<1000) return json({error:`Blocked: this needs about ${cj.input_tokens} tokens and would pass your safe limit. Start a new chat, switch group, or wait for 1 AM.`},429);
 const max=Math.min(MAXOUT,room), hold=cj.input_tokens+max;
 const add=async n=>{const u=await read();u[group]=Math.max(0,u[group]+n);await store.setJSON(day,u)};
 await add(hold);
 const r=await call("",{...base,max_output_tokens:max,stream:true});
 if(!r.ok){await add(-hold);const e=await r.json();return json({error:e.error?.message},r.status)}
 let buf="";const dec=new TextDecoder();
 const tap=new TransformStream({async transform(chunk,ctl){
  ctl.enqueue(chunk);buf+=dec.decode(chunk,{stream:true});
  const lines=buf.split("\n");buf=lines.pop();
  for(const l of lines){if(!l.startsWith("data:"))continue;
   try{const u=JSON.parse(l.slice(5)).response?.usage;if(u) await add(u.total_tokens-hold)}catch{}}
 }});
 return new Response(r.body.pipeThrough(tap),{headers:{"content-type":"text/event-stream"}});
};
export const config={path:"/api/chat"};
