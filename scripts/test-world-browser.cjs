/* eslint-disable @typescript-eslint/no-require-imports */
// Browser bridge for the local disposable PostgreSQL fixture only. No external requests.
const {chromium}=require("playwright")
const {spawn}=require("node:child_process")
const fs=require("node:fs/promises")
const assert=require("node:assert/strict")
const {randomUUID}=require("node:crypto")
const preview=process.env.WORLD_PREVIEW==="1"
const url="http://127.0.0.1:34517"
module.exports=async({user,admin,manager,run,p,owner,setup})=>{
 const event=await owner("create",{...setup,starts:new Date(Date.now()+305000000),closes:new Date(Date.now()+290000000)})
 const operate=(id,a,d)=>run(id,"select public.world_action($1,$2,$3) value",[a,event,d])
 await operate(admin,"status",{status:"open",version:1})
 for(const player of p.slice(1,preview?10:8))await operate(admin,"add",{player})
 const proc=spawn(process.execPath,[require.resolve("next/dist/bin/next"),"start","-H","127.0.0.1","-p","34517"],{windowsHide:true,stdio:"ignore"})
 const browser=await chromium.launch({channel:"chrome",headless:!preview||process.env.WORLD_SMOKE==="1"})
 let page
 const errors=[]
 const folder="docs/world-events"
 await fs.mkdir(folder,{recursive:true})
 try{
  for(let n=0;n<45;n++){try{if((await fetch(url)).ok)break}catch{}await new Promise(ok=>setTimeout(ok,400))}
  const actors={player:user,owner:admin,manager}
  const profiles={player:"viewer",owner:"admin",manager:"match_manager"}
  function session(actor){
   const id=actors[actor],exp=Math.floor(Date.now()/1000)+3600
   const u={id,role:"authenticated",aud:"authenticated",email:actor+"@local.invalid",user_metadata:{},app_metadata:{},identities:actor==="player"?[{provider:"discord"}]:[]}
   const encode=x=>Buffer.from(JSON.stringify(x)).toString("base64url")
   return {access_token:encode({alg:"HS256"})+"."+encode({sub:id,exp,role:"authenticated"})+".c2ltdWxhdGVk",refresh_token:randomUUID(),token_type:"bearer",expires_in:3600,expires_at:exp,user:u}
  }
  const sessions=Object.fromEntries(Object.keys(actors).map(a=>[a,session(a)]))
  async function fresh(){
   const page=await browser.newPage({viewport:{width:1440,height:900}})
   page.setDefaultTimeout(13000)
   page.on("pageerror",e=>errors.push(e.message.slice(0,180)))
   await page.route("**/*",async route=>{
    const req=route.request(),u=new URL(req.url()),path=u.pathname
    if(u.origin===url)return route.continue()
    if(u.origin!=="http://127.0.0.1:54544")return route.abort()
    const headers={"access-control-allow-origin":url,"access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,OPTIONS","content-type":"application/json"}
    const send=(data,status=200)=>route.fulfill({headers,status,body:JSON.stringify(data)})
    if(req.method()==="OPTIONS")return send({})
    const actor=Object.keys(actors).find(k=>req.headers().authorization==="Bearer "+sessions[k].access_token)
    const id=actors[actor]??null
    const args=req.postData()?req.postDataJSON():{}
    try{
     if(path==="/auth/v1/authorize"){
      assert.equal(u.searchParams.get("provider"),"discord")
      assert.equal(u.searchParams.get("redirect_to"),url+"/auth/discord")
      assert(u.searchParams.has("code_challenge"))
      return route.fulfill({status:302,headers:{location:url+"/auth/discord?code=local-authorization"}})
     }
     if(path==="/auth/v1/token"){
      if(args.auth_code){assert(args.code_verifier);return send(sessions.player)}
      return send(sessions[args.email.split("@")[0]])
     }
     if(path==="/auth/v1/user")return actor?send(sessions[actor].user):send({},401)
     if(path==="/auth/v1/logout")return send({})
     if(path==="/rest/v1/profiles")return send([{role:profiles[actor]}])
     if(path.endsWith("/league_snapshot"))return send(await run(id,"select public.league_snapshot() value"))
     if(path.endsWith("/world_read"))return send(await run(id,"select public.world_read($1,$2) value",[args.p_id,args.p_manage]))
     if(path.endsWith("/world_action"))return send(await run(id,"select public.world_action($1,$2,$3) value",[args.p_action,args.p_event,args.p_data]))
     return send([])
    }catch(err){errors.push(path+" "+err.message.slice(0,120));return send({message:"Local fixture rejected request"},400)}
   })
   return page
  }
  const shot=async name=>{await page.waitForTimeout(650);await page.screenshot({path:folder+"/"+name+".png"})}
  const open=async()=>{
   await page.goto(url+"/events/"+event)
   await page.waitForSelector(".we-realm")
   await page.waitForSelector(".we-skip")
   await page.click(".we-skip")
  }
  if(preview){
   await login("owner")
   const desk=page
   await desk.goto(url+"/admin/events")
   page=await fresh()
   await page.goto(url+"/events/"+event)
   await page.bringToFront()
   if(process.env.WORLD_SMOKE==="1"){
    await desk.waitForSelector(".we-desk .we-id")
    await page.click(".we-skip")
    await page.click(".discord-signin")
    await page.waitForURL(url+"/events/"+event)
    await page.click(".we-skip")
    await page.getByText("Join Event",{exact:true}).click()
    await desk.waitForSelector(".we-editor",{timeout:25000})
    console.log("PASS two-window preview and tenth player registration")
    return
   }
   console.log("Local simulation only. Player and Owner windows share disposable event data. Close both to exit.")
   await Promise.all([desk,page].map(p=>p.waitForEvent("close",{timeout:0}).catch(()=>{})))
   return
  }
  page=await fresh()
  await page.goto(url+"/events");await page.waitForSelector(".world-row")
  await shot("index")
  await open();await page.waitForTimeout(1600)
  // Measure actual Web Audio output inside this test page. No device recording.
  await page.evaluate(async()=>{
   const {Atmosphere}=await import("/veil/audio.js")
   const init=Atmosphere.prototype.init
   Atmosphere.prototype.init=function(ctx){
    init.call(this,ctx)
    const analyser=ctx.createAnalyser()
    this.master.connect(analyser)
    globalThis.testMix=this
    globalThis.testPeak=()=>{
     const d=new Float32Array(analyser.fftSize)
     analyser.getFloatTimeDomainData(d)
     return Math.max(...d.map(Math.abs))
    }
   }
  })
  await page.getByRole("button",{name:"Enable sound"}).click()
  await page.getByRole("button",{name:"Mute sound"}).waitFor()
  await page.waitForFunction(()=>globalThis.testPeak()>.002)
  await page.getByRole("button",{name:"Event settings"}).click()
  await page.getByRole("slider",{name:"Ambience"}).fill("0")
  await page.click(".we-close")
  await page.waitForFunction(()=>globalThis.testMix.bed===0)
  await page.waitForTimeout(1200)
  await page.mouse.move(630,615)
  await page.waitForFunction(()=>globalThis.testMix.lastDrop>0&&globalThis.testPeak()>.008)
  console.log("PASS ambient output and isolated water hover")
  await page.mouse.move(750,625,{steps:20})
  await page.getByRole("button",{name:"Mute sound"}).click()
  await page.waitForFunction(()=>globalThis.testMix.ctx.state==="suspended")
  await shot("veil")
  console.log("Desktop graphics",await page.locator(".we-realm").evaluate(el=>[el.dataset.fps,el.dataset.quality]))
  await page.click(".discord-signin")
  await page.waitForURL(url+"/events/"+event)
  await page.click(".we-skip")
  await page.getByText("Join Event",{exact:true}).click()
  await page.waitForSelector(".we-panel")
  await shot("registered")
  const state=async()=> (await run(admin,"select public.world_read($1,true) value",[event])).events[0]
  assert.equal((await state()).count,8)
  await page.close()
  await operate(admin,"add",{player:p[8]});await operate(admin,"add",{player:p[9]})
  async function login(actor){
   page=await fresh();await page.goto(url+"/login")
   await page.fill("#email",actor+"@local.invalid");await page.fill("#password","local-placeholder")
   await page.click("form button")
   await page.waitForURL(url+(actor==="owner"?"/":"/admin"))
  }
  await login("owner")
  await page.goto(url+"/admin/events")
  await page.waitForSelector(".we-editor")
  await page.locator(".we-editor").scrollIntoViewIfNeeded()
  await shot("owner")
  page.once("dialog",dialog=>dialog.accept())
  await page.getByText("Confirm teams",{exact:true}).click()
  await page.getByText("Reopen lineup",{exact:true}).waitFor()
  assert((await state()).confirmed)
  await page.close()
  await login("manager")
  await page.goto(url+"/add-match?event="+event)
  await page.getByText("Fill manual lineup").click()
  assert(await page.inputValue("#radiant0"))
  await page.close()
  page=await fresh();await open();await page.waitForTimeout(1900)
  await shot("confirmed")
  // The hit targets continuously track the floating 3D pillars. Click the current projection.
  const slot=page.locator('[data-slot="3"]')
  const box=await slot.boundingBox()
  assert(box&&box.width>5&&box.height>5)
  const x=box.x+box.width/2,y=box.y+box.height/2
  await page.mouse.move(x,y)
  await page.locator(".we-tip").waitFor()
  await page.mouse.click(x,y)
  await page.waitForSelector(".we-panel");await shot("pillar")
  await page.getByText("Open profile ↗").waitFor()
  await page.click(".we-close")
  await page.setViewportSize({width:390,height:844})
  await page.waitForTimeout(1600);await shot("mobile")
  console.log("Mobile viewport graphics",await page.locator(".we-realm").evaluate(el=>[el.dataset.fps,el.dataset.quality]))
  await page.locator(".we-nav button").nth(1).click()
  await shot("roster")
  await page.close()
  const e=await state()
  for(let i=0;i<2;i++)await operate(manager,"record",{payload:{id:randomUUID(),played_at:new Date().toISOString(),winner_team:"radiant",participants:e.lineup.map((pid,n)=>({player_id:pid,team:n<5?"radiant":"dire"}))}})
  page=await fresh();await page.goto(url+"/events/"+event)
  await page.waitForSelector(".we-reveal");await page.waitForTimeout(3250);await shot("champions")
  await page.close()
  page=await fresh()
  await page.addInitScript(()=>{const fn=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t,...args){return t==="webgl2"?null:fn.call(this,t,...args)}})
  await page.goto(url+"/events/"+event)
  await page.locator(".we-nav button").nth(1).click()
  assert.equal(await page.locator(".we-lineup button").count(),10)
  await shot("fallback")
  assert.deepEqual(errors,[])
  console.log("PASS local OAuth redirect and callback, website registration, staff login, confirmation, lineup import, pillars, mobile, champions and fallback")
 }catch(e){
  if(page&&!page.isClosed()){
   console.log((await page.locator("body").innerText()).slice(0,390),errors.slice(0,3))
   await page.screenshot({path:".next-build/world-fail.png"})
  }
  throw e
 }finally{await browser.close();proc.kill()}
}
