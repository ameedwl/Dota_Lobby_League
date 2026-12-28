/* eslint-disable @typescript-eslint/no-require-imports -- In-process React regression runner. */
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),Module=require("node:module"),ts=require("typescript");
const {JSDOM}=require("jsdom");
const dom=new JSDOM("<div id='root'></div>",{url:"http://localhost",pretendToBeVisual:true});
for(const key of ["window","document","HTMLElement","HTMLInputElement","HTMLSelectElement","FormData","Event"])global[key]=dom.window[key];
global.IS_REACT_ACT_ENVIRONMENT=true;
global.requestAnimationFrame=fn=>fn();
const React=require("react"),{act}=React,{createRoot}=require("react-dom/client");
const rootPath=path.resolve(__dirname,"../src"),originalLoad=Module._load;
let snapshot={players:Array.from({length:10},(_,i)=>({id:"p"+i,name:"Player "+i,nickname:"P"+i,createdAt:"2026-01-01"})),matches:[],settings:{name:"League",season:"I"}};
let friendRole="viewer",revoked=false;
let routeId="m1",sessionRole="admin";
const screenshotMock=require("./screenshot-test-client.cjs")({getRole:()=>sessionRole,getMatches:()=>snapshot.matches});
dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute("open","");};
dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute("open");};
let authEvent,authFailure=false,readFailure=false,saveFailure=false,saved,pushed;
const client={auth:{async getSession(){return {data:{session:sessionRole?{access_token:"test-session"}:null}};},onAuthStateChange(fn){authEvent=fn;fn("INITIAL_SESSION");return {data:{subscription:{unsubscribe(){}}}};},async getUser(){return {data:{user:sessionRole?{id:"admin"}:null},error:authFailure?{message:"offline"}:null};}},
storage:screenshotMock.storage,
from(table){
 if(table==="match_activity")return {select(){return this;},eq(){return this;},order(){return this;},async range(){return {data:[],error:null};}};
 if(table==="players"){let player;return {insert(p){player=p;return this;},update(p){player=p;return this;},eq(){return this;},async select(){if(sessionRole!=="admin")return {data:[],error:{message:"Only admin"}};snapshot.players=snapshot.players.some(p=>p.id===player.id)?snapshot.players.map(p=>p.id===player.id?player:p):[...snapshot.players,player];return {data:[{id:player.id}],error:null};}};}if(table!=="profiles")return screenshotMock.from(table);return {select(){return this;},eq(){return this;},async maybeSingle(){return {data:{role:sessionRole},error:null};}}},
async rpc(name,args){
 if(name==="register_community_player"){
   assert.ok(["admin","match_manager"].includes(sessionRole));
   assert.equal(args.p_id,undefined);
   const id=crypto.randomUUID();
   snapshot.players.push({id,name:args.p_name,nickname:args.p_nickname,dotaAccountId:args.p_dota_account_id,avatarUrl:args.p_avatar});
   return {data:id,error:null};
 }
 if(name==="league_accounts")return {data:[{user_id:"admin",assigned_role:"admin",account:"Owner",registrations:0},
   {user_id:"friend",assigned_role:friendRole,account:"Friend",revoked_at:revoked?"2026-12-19":null,registrations:0}],error:null};
 if(name==="set_match_manager"){
   assert.equal(args.p_user_id,"friend");friendRole=args.p_enabled?"match_manager":"viewer";revoked=!args.p_enabled;
   return {error:null};
 }
 if(name==="match_credits")return {data:{registered:"Match Manager",updated:"You",source:"Manual Entry",lastSource:"Match edit"},error:null};
 if(name==="replace_match_screenshot"||name==="prepare_screenshot_upload"||name==="discard_screenshot_upload"||name==="complete_screenshot_cleanup")return screenshotMock.rpc(name,args);
 if(name==="world_read")return {data:{events:[]},error:null};
 if(name==="league_snapshot")return {data:structuredClone(snapshot),error:readFailure?{message:"offline"}:null};
 saved=args;return {error:saveFailure?{message:"save failed"}:null};}};
const timers=new Map();let timerId=0;
global.setInterval=(fn,ms)=>{timers.set(++timerId,{fn,ms});return timerId;};
global.clearInterval=id=>timers.delete(id);
Module._load=function(id,parent,isMain){
 if(id==="next/navigation")return {useRouter:()=>({push:p=>pushed=p}),usePathname:()=>"/matches/new",useParams:()=>({id:routeId})};
 if(id==="next/link")return {__esModule:true,default:({children,...props})=>React.createElement("a",props,children)};
 if(id==="./supabase"||id==="@/lib/supabase")return {getSupabase:()=>client,backendError:e=>e.message};
 if(id==="./backend")return {decodeSnapshot:s=>({...s,allMatches:s.matches}),encodeMatch:m=>m,encodePlayer:p=>p};
 if(id.startsWith("@/"))id=path.join(rootPath,id.slice(2));
 return originalLoad.call(this,id,parent,isMain);
};
for(const ext of [".ts",".tsx"])require.extensions[ext]=(mod,file)=>{
 const result=ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true},fileName:file});
 mod._compile(result.outputText,file);
};
const {AuthProvider}=require("../src/lib/auth"),{LeagueProvider}=require("../src/lib/store");
const {LeagueStatus}=require("../src/components/league-status"),{AdminGate}=require("../src/components/admin-gate"),{MatchForm}=require("../src/components/match-form");
const h=React.createElement;
const root=createRoot(document.getElementById("root"));
const wrap=child=>h(AuthProvider,null,h(LeagueProvider,null,h(LeagueStatus,null,h(AdminGate,null,child))));
async function settle(fn=()=>{}){await act(async()=>{await fn();await new Promise(r=>setTimeout(r,10));});}
async function fill(id,value){await settle(()=>{const el=document.getElementById(id);Object.getOwnPropertyDescriptor(el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype,"value").set.call(el,value);el.dispatchEvent(new Event(el instanceof HTMLSelectElement?"change":"input",{bubbles:true}));});}
const values=()=>Object.fromEntries([...document.querySelectorAll("input:not([type=checkbox]),select")].map(el=>[el.id,el.value]));
async function poll(){await settle(()=>{for(const t of timers.values())if(t.ms===15000)t.fn();});}
async function focus(){await settle(()=>window.dispatchEvent(new Event("focus")));}
async function submit(){await settle(()=>document.querySelector("form").dispatchEvent(new Event("submit",{bubbles:true,cancelable:true})));}
(async()=>{
 await settle(()=>root.render(wrap(h(MatchForm))));
 for(let i=0;i<5;i++){await fill("radiant"+i,"p"+i);await fill("dire"+i,"p"+(i+5));}
 for(const [id,value] of Object.entries({winner:"dire",mvp:"p7","runner-up-mvp":"p2","radiant-score":"25","dire-score":"42",duration:"38.5","dota-id":"123456789","played-at":"2026-09-18T13:45"}))await fill(id,value);
 const draft=values();assert.equal(draft.duration,"38.5");assert.equal(draft.dire4,"p9");assert.equal(draft["runner-up-mvp"],"p2");
 assert.equal(document.querySelectorAll("#mvp option").length,6);assert.equal(document.querySelectorAll("#runner-up-mvp option").length,6);
 assert.deepEqual([...document.querySelectorAll("#mvp option")].map(x=>x.value),["","p5","p6","p7","p8","p9"]);
 assert.deepEqual([...document.querySelectorAll("#runner-up-mvp option")].map(x=>x.value),["","p0","p1","p2","p3","p4"]);
 // Two 15-second polling callbacks represent 30 seconds of shared refreshes.
 await poll();await poll();assert.deepEqual(values(),draft);
 await focus();await settle(()=>authEvent("TOKEN_REFRESHED"));assert.deepEqual(values(),draft);
 readFailure=true;await poll();assert.deepEqual(values(),draft);readFailure=false;await poll();assert.deepEqual(values(),draft);
 authFailure=true;await focus();assert.deepEqual(values(),draft);await submit();assert.equal(saved,undefined);authFailure=false;await focus();
 saveFailure=true;await submit();assert.deepEqual(values(),draft);saveFailure=false;
 await submit();assert.equal(saved.p_match.participants.length,10);assert.equal(saved.p_match.durationMinutes,38.5);assert.equal(saved.p_match.runnerUpMvpPlayerId,"p2");assert.ok(pushed);assert.ok(Object.values(values()).every(v=>v===""));
 console.log("PASS Add Match: all fields survive polling, focus, token refresh, errors; failed save preserves and successful save clears.");

 const savedManual=saved,originalFetch=global.fetch;
 const {parseOpenDotaMatch}=require("../src/lib/opendota");
 snapshot.players=snapshot.players.map((p,i)=>({...p,dotaAccountId:String(100+i)}));await poll();
 const imported=parseOpenDotaMatch({match_id:777777777,radiant_win:true,radiant_score:42,dire_score:31,duration:2322,start_time:1789900019,players:snapshot.players.map((p,i)=>({account_id:Number(p.dotaAccountId),player_slot:i<5?i:i+123}))},"777777777");
 const press=async text=>settle(()=>[...document.querySelectorAll("button")].find(b=>b.textContent===text).click());
 let imports=0;
 global.fetch=async(url,options)=>{imports++;assert.equal(url,"/api/opendota/match/777777777");assert.equal(options.headers.Authorization,"Bearer test-session");return Response.json(imported);};
 await settle(()=>root.render(wrap(h(MatchForm,{key:"import-test"}))));
 await fill("radiant0","p0");await fill("dire0","p5");await fill("winner","dire");await fill("mvp","p5");await fill("runner-up-mvp","p0");await fill("duration","99");
 await fill("import-dota-id","777777777");const manualBeforeFetch=values();
 await press("Fetch Match");assert.equal(saved,savedManual);assert.equal(values().duration,"99");assert.equal(values().mvp,"p5");
 assert.deepEqual(Array.from({length:10},(_,i)=>values()["import-slot-"+i]),snapshot.players.map(p=>p.id));
 const previewDraft=values();await poll();await focus();assert.deepEqual(values(),previewDraft);
 await press("Use this match data");assert.equal(saved,savedManual);assert.equal(values().winner,"radiant");assert.equal(values().duration,"38.7");assert.equal(values()["radiant-score"],"42");assert.equal(values()["dire-score"],"31");assert.equal(values()["dota-id"],"777777777");assert.equal(values().mvp,"");assert.equal(values()["runner-up-mvp"],"");
 for(let i=0;i<5;i++){assert.equal(values()["radiant"+i],"p"+i);assert.equal(values()["dire"+i],"p"+(i+5));}
 const importedDraft=values();await poll();await focus();assert.deepEqual(values(),importedDraft);
 await fill("mvp","p1");await fill("runner-up-mvp","p6");await submit();
 assert.equal(saved.p_match.entry_method,"opendota");assert.equal(saved.p_match.playedAt,imported.playedAt);assert.equal(saved.p_match.mvpPlayerId,"p1");assert.equal(saved.p_match.runnerUpMvpPlayerId,"p6");assert.equal(saved.p_match.durationMinutes,38.7);
 assert.ok(Object.values(values()).every(v=>v===""));
 await settle(()=>root.render(wrap(h(MatchForm,{key:"import-errors"}))));await fill("duration","91");await fill("import-dota-id","bad");await press("Fetch Match");assert.equal(imports,1);assert.equal(values().duration,"91");
 await fill("import-dota-id","777777777");const failedDraft=values();
 global.fetch=async()=>{throw new Error("Network failure");};await press("Fetch Match");assert.deepEqual(values(),failedDraft);
 global.fetch=async()=>Response.json({error:"This match was not found on OpenDota."},{status:404});await press("Fetch Match");assert.deepEqual(values(),failedDraft);
 global.fetch=async()=>Response.json({...imported,participants:imported.participants.map((p,i)=>({...p,accountId:i===0?"999":i===1?null:p.accountId}))});
 await press("Fetch Match");assert.equal(values()["import-slot-0"],"");assert.equal(values()["import-slot-1"],"");
 await press("Use this match data");assert.equal(values().duration,"91");assert.ok(document.body.textContent.includes("Assign ten different"));
 await fill("import-slot-0","p0");await fill("import-slot-1","p0");await press("Use this match data");assert.equal(values().duration,"91");
 await fill("import-slot-1","p1");await press("Use this match data");assert.equal(values().duration,"38.7");
 const latestSaved=saved;
 snapshot.matches=[{...latestSaved.p_match,id:"existing-import"}];await poll();await submit();assert.equal(saved,latestSaved);assert.ok(document.body.textContent.includes("This Dota match has already been imported."));
 await fill("import-dota-id","777777777");await press("Fetch Match");assert.ok(document.querySelector('a[href="/matches/existing-import"]'));
 snapshot.matches=[];await poll();
 let finishFetch;global.fetch=()=>new Promise(resolve=>{finishFetch=()=>resolve(Response.json(imported));});
 await press("Fetch Match");assert.equal([...document.querySelectorAll("button")].find(b=>b.textContent==="Fetching match from OpenDota...").disabled,true);
 await settle(()=>finishFetch());await press("Discard preview");assert.equal(values().duration,"38.7");
 global.fetch=originalFetch;saved=savedManual;
 assert.equal(manualBeforeFetch.duration,"99");
 console.log("PASS OpenDota form: explicit confirmation, ten mappings, unknown/anonymous assignment, no automatic save, manual awards, duplicates, failures, loading, exact time, and polling/focus draft preservation.");

 const supportFile=path.join(__dirname,"../tools/dota-replay-parser/output/support-check/match-9073626519.json");
 const localFile=fs.existsSync(supportFile)?supportFile:path.join(__dirname,"../tools/dota-replay-parser/output/private-test/match-9073626519.json");
 const exportData=JSON.parse(fs.readFileSync(fs.existsSync(localFile)?localFile:path.join(__dirname,"fixtures/replay.json"),"utf8"));
 const previousPlayers=snapshot.players;
 snapshot.players=previousPlayers.map((player,i)=>({...player,dotaAccountId:i===0?undefined:exportData.players[i].accountId}));
 await poll();
 await settle(()=>root.render(wrap(h(MatchForm,{key:"replay-test"}))));
 const replayDrop=async(name,data)=>settle(()=>{
   const event=new Event("drop",{bubbles:true,cancelable:true});
   Object.defineProperty(event,"dataTransfer",{value:{files:[{name,size:data.length,text:async()=>data}]}});
   document.querySelector(".replay-drop").dispatchEvent(event);
 });
 await press("Replay Import");
 await replayDrop("test.dem","bad");assert.match(document.body.textContent,/Parse .dem/);
 await replayDrop("test.json","bad");assert.match(document.body.textContent,/Invalid JSON/);
 await replayDrop("test.json",JSON.stringify(exportData));
 await replayDrop("replacement.json",JSON.stringify({...exportData,warnings:["New preview"]}));
 assert.ok(document.body.textContent.includes("New preview"));
 const browse=document.getElementById("replay-file");
 Object.defineProperty(browse,"files",{configurable:true,value:[{name:"match.json",size:20000,text:async()=>JSON.stringify(exportData)}]});
 await settle(()=>browse.dispatchEvent(new Event("change",{bubbles:true})));
 assert.ok(!document.body.textContent.includes("New preview"));
 assert.equal(values()["replay-player-0"],"");assert.equal(values()["replay-player-1"],"p1");
 assert.equal(saved,savedManual);
 await fill("replay-player-0","p0");await fill("replay-position-0","4");
 await settle(()=>document.querySelector(".replay-slot input[type=checkbox]").click());
 await fill("replay-award-0","p5");await fill("replay-award-1","p0");
 const replayDraft=values();await poll();await poll();await focus();await settle(()=>authEvent("TOKEN_REFRESHED"));
 assert.deepEqual(values(),replayDraft);assert.equal(saved,savedManual);
 await press("Manual Entry");await press("Replay Import");assert.deepEqual(values(),replayDraft);
 saveFailure=true;await press("Save replay match");assert.deepEqual(values(),replayDraft);saveFailure=false;
 await press("Save replay match");
 assert.equal(saved.p_create,true);assert.equal(saved.p_mvp,"p5");assert.equal(saved.p_runner,"p0");
 assert.deepEqual(saved.p_mappings[0],{playerId:"p0",link:true,position:4});
 assert.deepEqual(saved.p_replay,exportData);assert.equal(pushed,"/matches/"+saved.p_id);
 snapshot.matches=[{id:"history",updatedAt:"original-version",dotaMatchId:exportData.match.matchId,playedAt:"2026-01-01T00:00:00Z",winner:"dire",
   participants:exportData.players.map((p,i)=>({team:p.team,playerId:"p"+i,confirmedPosition:i?null:3}))}];
 await poll();
 await settle(()=>root.render(wrap(h(MatchForm,{key:"enrich-test"}))));
 await press("Replay Import");await replayDrop("test.json",JSON.stringify(exportData));
 assert.equal(values()["replay-target"],"history");
 assert.ok([...document.querySelectorAll("button")].find(b=>b.textContent==="Create New Match").disabled);
 await fill("replay-player-0","p0");assert.equal(values()["replay-position-0"],"3");
 await press("Confirm enrichment");assert.equal(saved.p_create,true);
 await settle(()=>document.getElementById("review-confirm").click());await focus();await press("Confirm enrichment");
 assert.equal(saved.p_create,false);assert.equal(saved.p_expected_updated_at,"original-version");
 assert.ok(saved.p_confirm_date);assert.equal(saved.p_mvp,null);assert.equal(saved.p_id,"history");
 await press("Cancel import");assert.equal(document.querySelector("#replay-player-0"),null);
 const replayMatch={...snapshot.matches[0],replayImported:true,participants:exportData.players.map((p,i)=>({
   ...snapshot.matches[0].participants[i],heroId:p.heroId,kills:p.kills,deaths:p.deaths,assists:p.assists,details:{gpm:p.gpm,xpm:p.xpm,
     observerWardsPlaced:p.observerWardsPlaced,sentryWardsPlaced:p.sentryWardsPlaced,wardsPurchased:p.wardsPurchased,
     observerWardsDestroyed:p.observerWardsDestroyed,sentryWardsDestroyed:p.sentryWardsDestroyed,buybacks:p.buybacks}
 }))};
 const initialFrom=client.from;
 client.from=table=>table==="match_replays"?{select(){return this;},eq(){return this;},async single(){return {data:{
   draft:exportData.draft,player_data:{p0:{inventory:exportData.players[0].inventory}},metadata:{parser:exportData.parser,status:exportData.status}
 }};}}:initialFrom(table);
 const {ReplayScoreboard}=require("../src/components/replay-scoreboard");
 await settle(()=>root.render(wrap(h(ReplayScoreboard,{match:replayMatch,players:snapshot.players}))));
 assert.equal(document.querySelectorAll(".replay-line").length,10);
 const {statLabels}=require("../src/lib/replay-display");
 const ordered=["radiant","dire"].flatMap(team=>replayMatch.participants.filter(p=>p.team===team));
 document.querySelectorAll(".replay-line").forEach((line,i)=>{
   const displayed=new Map(Array.from(line.querySelectorAll("dt"),dt=>[dt.textContent,dt.nextElementSibling.textContent]));
   for(const [key,value] of Object.entries(ordered[i].details)){
     assert.equal(displayed.get(statLabels[key]),value==null?undefined:String(value));
   }
 });
 assert.equal(document.querySelectorAll(".replay-event").length,exportData.draft.length);
 assert.ok(document.body.textContent.includes("Inventory"));
 client.from=initialFrom;
 await settle(()=>root.render(wrap(h(MatchForm,{key:"replay-edit",match:replayMatch}))));
 assert.equal(values()["radiant-position-0"],"3");await fill("radiant-position-0","5");await poll();await submit();
 assert.equal(saved.p_match.participants[0].confirmedPosition,5);
 snapshot.players=previousPlayers;snapshot.matches=[];saved=savedManual;await poll();
 console.log("PASS Replay drop, review, mapping, link, position, manual awards, polling, duplicate protection, enrichment and cancel.");

 const beforeHeroSave=saved;
 await settle(()=>root.render(wrap(h(MatchForm,{key:"hero-manual"}))));
 global.fetch=async()=>{throw new Error("OpenDota unavailable");};await fill("import-dota-id","777777777");await press("Fetch Match");
 for(let i=0;i<5;i++){await fill("radiant"+i,"p"+i);await fill("dire"+i,"p"+(i+5));}
 await fill("winner","radiant");await fill("mvp","p0");await fill("runner-up-mvp","p5");
 await settle(()=>document.getElementById("record-heroes").click());
 await fill("radiant-hero-0-search","mag");assert.ok([...document.querySelectorAll("#radiant-hero-0 option")].some(o=>o.textContent==="Magnus"));
 await fill("radiant-hero-0", "1");await submit();assert.equal(saved,beforeHeroSave);assert.ok(document.body.textContent.includes("all ten"));
 for(let i=0;i<5;i++){await fill("radiant-hero-"+i,String(i+1));await fill("dire-hero-"+i,String(i+6));}
 await press("Add radiant ban");await fill("ban-0","11");await press("Add dire ban");await fill("ban-1","11");
 await submit();assert.equal(saved,beforeHeroSave);assert.ok(document.body.textContent.includes("only be banned once"));
 await fill("ban-1","1");await submit();assert.ok(document.body.textContent.includes("also be played"));
 await fill("ban-1","12");const heroesDraft=values();await poll();await focus();assert.deepEqual(values(),heroesDraft);assert.equal(document.getElementById("record-heroes").checked,true);
 await submit();assert.deepEqual(saved.p_match.participants.map(p=>p.heroId),[1,2,3,4,5,6,7,8,9,10]);assert.equal(saved.p_match.bans.length,2);
 const heroMatch={...saved.p_match,id:"hero-match",updatedAt:"hero-version"};
 await settle(()=>root.render(wrap(h(MatchForm,{key:"hero-edit",match:heroMatch}))));assert.equal(values()["radiant-hero-0"],"1");assert.equal(values()["ban-0"],"11");
 await fill("radiant-hero-0","13");await press("Remove");
 const editedHeroDraft=values();await poll();await focus();assert.deepEqual(values(),editedHeroDraft);
 await submit();assert.equal(saved.p_match.participants[0].heroId,13);assert.equal(saved.p_match.bans.length,1);assert.equal(saved.p_match.mvpPlayerId,"p0");assert.equal(saved.p_match.runnerUpMvpPlayerId,"p5");
 await settle(()=>root.render(wrap(h(MatchForm,{key:"hero-clear",match:heroMatch}))));await settle(()=>document.getElementById("record-heroes").click());await submit();assert.ok(saved.p_match.participants.every(p=>p.heroId===null));
 await settle(()=>root.render(wrap(h(MatchForm,{key:"hero-import"}))));
 global.fetch=async()=>Response.json({...imported,participants:imported.participants.map((p,i)=>({...p,heroId:i+1})),bans:[{team:"dire",heroId:12}]});
 await fill("import-dota-id","777777777");await press("Fetch Match");assert.ok(document.querySelector('[aria-label="Import Dota match"]').textContent.includes("Anti-Mage"));
 await press("Use this match data");assert.equal(document.getElementById("record-heroes").checked,true);assert.equal(values()["dire-hero-4"],"10");assert.equal(values()["ban-0"],"12");
 await fill("dire-hero-4","13");const correctedImport=values();await poll();await focus();assert.deepEqual(values(),correctedImport);
 snapshot.matches=[heroMatch];routeId=heroMatch.id;await poll();
 await settle(()=>root.render(wrap(h(require("../src/app/matches/[id]/page").default))));assert.ok(document.body.textContent.includes("Anti-Mage"));assert.ok(document.body.textContent.includes("Draft / Bans"));
 await settle(()=>root.render(wrap(h(require("../src/app/stats/page").default))));assert.ok(document.body.textContent.includes("Most Picked Heroes"));assert.ok(document.body.textContent.includes("1 matches with complete hero data"));
 routeId="p0";await settle(()=>root.render(wrap(h(require("../src/app/players/[id]/page").default))));assert.ok(document.body.textContent.includes("Hero Stats"));assert.ok(document.body.textContent.includes("Anti-Mage"));
 const region=()=>document.querySelector("#ld-section");
 const owner=snapshot.players.find(p=>p.id==="p0");
 const universe={hero:86,previous:128,generation:2,revision:0,settings:null,persona:false};
 owner.universe=universe;
 const priorRpc=client.rpc;
 client.rpc=async(name,args)=>{
   if(name!=="save_profile_appearance")return priorRpc(name,args);
   assert.equal(args.p_revision,universe.revision);
   assert.equal(args.p_player,"p0");
   universe.settings=args.p_settings;universe.revision++;
   return {error:null};
 };
 await poll();
 const art=()=>document.querySelector(".lu-art");
 assert.equal(art().getAttribute("src"),"/dossier/archive.webp");
 await settle(()=>{for(const img of [art(),document.querySelector(".lu-before img")])img.dispatchEvent(new Event("load"));});
 const reveal=document.querySelector(".lu-reveal");
 assert.ok(reveal);
 await poll();await focus();
 assert.equal(document.querySelector(".lu-reveal"),reveal);
 await press("Edit profile appearance");
 const selectRealm=document.querySelectorAll(".lu-editor select")[1];
 await settle(()=>{selectRealm.value="undertow";selectRealm.dispatchEvent(new Event("change",{bubbles:true}));});
 await poll();assert.equal(art().getAttribute("src"),"/dossier/undertow.webp");
 await press("Mobile preview");assert.ok(document.querySelector(".lu-mobile"));
 await press("Cancel");assert.equal(art().getAttribute("src"),"/dossier/archive.webp");
 assert.equal(document.querySelector(".lu-reveal"),null);
 await press("Edit profile appearance");
 const pick=document.querySelectorAll(".lu-editor select")[1];
 await settle(()=>{pick.value="veil";pick.dispatchEvent(new Event("change",{bubbles:true}));});
 await press("Save appearance");await poll();assert.equal(art().getAttribute("src"),"/dossier/veil.webp");
 await settle(()=>art().dispatchEvent(new Event("error")));
 assert.equal(art().getAttribute("src"),"/dossier/eclipse.webp");
 await press("Edit profile appearance");await press("Restore default appearance");await press("Save defaults");
 assert.equal(universe.settings,null);
 universe.persona=true;await poll();
 assert.ok(art().classList.contains("lu-knight"));
 const tint=document.querySelector(".lu").style.getPropertyValue("--tint");
 snapshot.matches=[{...heroMatch,participants:heroMatch.participants.map((p,i)=>i?p:{...p,heroId:86})}];await poll();
 assert.notEqual(document.querySelector(".lu").style.getPropertyValue("--tint"),tint);
 assert.equal(art().getAttribute("src"),"/dossier/eclipse.webp");
 delete owner.universe;client.rpc=priorRpc;snapshot.matches=[heroMatch];await poll();
 console.log("PASS Living Universes: single reveal, draft persistence, cancel, mobile preview, save, fallback, reset and permanent knight tint.");
 await press("Positions");assert.match(region().textContent,/No confirmed positions/);
 await press("Performance");assert.match(region().textContent,/Detailed player statistics aren’t available/);
 const detailed={...heroMatch,id:"scoreboard",participants:heroMatch.participants.map((p,i)=>i?p:{
   ...p,heroId:13,confirmedPosition:3,details:{kills:11,deaths:0,assists:6,heroDamage:19321,gpm:0}
 })};
 snapshot.matches=[heroMatch,detailed];await poll();
 const trend=region().querySelector('[aria-label="Trend metric"]');
 await settle(()=>{trend.value="gpm";trend.dispatchEvent(new Event("change",{bubbles:true}));});
 assert.match(region().querySelector(".ld-tip").textContent,/GPM · 0/);
 assert.equal(region().querySelectorAll(".ld-plot i").length,1);
 await press("Heroes");assert.equal(region().querySelectorAll(".ld-hero").length,2);
 await press("Positions");assert.match(region().textContent,/Offlane1 game/);
 await press("Records");assert.equal([...region().querySelectorAll("a")].find(a=>a.textContent.includes("19,321")).getAttribute("href"),"/matches/scoreboard");
 await press("Match History");assert.match(region().textContent,/11 \/ 0 \/ 6 K\/D\/A/);
 assert.equal(region().querySelectorAll(".ld-match").length,2);
 await press("Overview");assert.match(region().textContent,/1 of 2 matches with detailed statistics/);
 snapshot.matches=[];await poll();assert.match(region().textContent,/No matches yet/);
 console.log("PASS Dossier: manual, new and detailed profiles, trends with zeroes and gaps, multiple heroes, confirmed roles, records and history.");
 snapshot.matches=[];routeId="m1";saved=beforeHeroSave;global.fetch=originalFetch;
 console.log("PASS Heroes: offline manual entry, searchable catalog, complete/duplicate/conflict validation, bans, edit/remove, OpenDota preview/correction, hero displays and polling/focus preservation.");
 await settle(()=>root.render(wrap(h(MatchForm,{key:"new-draft"}))));
 await fill("radiant0","p0");await fill("dire0","p5");await fill("winner","radiant");await fill("mvp","p0");await fill("runner-up-mvp","p5");await fill("duration","21");
 snapshot.players=snapshot.players.filter(p=>p.id!=="p0");await poll();
 assert.equal(values().radiant0,"");assert.equal(values().mvp,"");assert.equal(values().dire0,"p5");assert.equal(values().duration,"21");assert.equal(values().winner,"radiant");assert.equal(values()["runner-up-mvp"],"p5");
 snapshot.players=snapshot.players.filter(p=>p.id!=="p5");await poll();assert.equal(values()["runner-up-mvp"],"");assert.equal(values().duration,"21");
 await settle(()=>[...document.querySelectorAll("button")].find(b=>b.textContent==="Clear form").click());assert.ok(Object.values(values()).every(v=>v===""));
 console.log("PASS Deleted player: only invalid slot/MVP removed; explicit Clear clears draft.");
 snapshot.players.unshift({id:"p0",name:"Player 0",nickname:"P0"},{id:"p5",name:"Player 5",nickname:"P5"});
 const match={...saved.p_match,id:"m1",updatedAt:"original-version"};snapshot.matches=[match];await poll();
 const EditPage=require("../src/app/matches/[id]/edit/page").default;
 await settle(()=>root.render(wrap(h(EditPage))));await fill("duration","77");await fill("radiant-score","99");const initialEdit=values();
 await fill("winner","radiant");
 assert.deepEqual(values(),{...initialEdit,winner:"radiant",mvp:"","runner-up-mvp":""});
 await fill("mvp","p0");await fill("runner-up-mvp","p7");
 const validAwards=values();await fill("winner","radiant");assert.deepEqual(values(),validAwards);
 // Replacing one awarded player clears just that award.
 await fill("dire2","");assert.equal(values()["runner-up-mvp"],"");assert.equal(values().mvp,"p0");assert.equal(values().duration,"77");
 await fill("dire2","p7");await fill("runner-up-mvp","p7");
 const editDraft=values();
 snapshot.matches=[{...match,durationMinutes:100,updatedAt:"new-version"}];await poll();await focus();assert.deepEqual(values(),editDraft);
 saveFailure=true;await submit();assert.equal(saved.p_expected_updated_at,"original-version");assert.equal(saved.p_match.durationMinutes,77);assert.deepEqual(values(),editDraft);
 snapshot.matches=[];await poll();assert.deepEqual(values(),editDraft);
 console.log("PASS Edit Match: winner/team changes prune only invalid awards; refresh preserves both awards and conflict version.");
 snapshot.matches=[{...match,mvpPlayerId:"p7",runnerUpMvpPlayerId:"p2"}];await poll();routeId="p2";
 const ProfilePage=require("../src/app/players/[id]/page").default;
 await settle(()=>root.render(wrap(h(ProfilePage))));
 const awardCard=[...document.querySelectorAll(".ld-tally > span")].find(el=>el.textContent.includes("Runner-up MVP"));
 assert.equal(awardCard.querySelector("b").textContent,"1");
 await press("Match History");
 assert.ok(document.querySelector(".ld-match").textContent.includes("Runner-up · P2"));
 await poll();
 assert.ok(document.querySelector(".ld-match").textContent.includes("Runner-up · P2"));
 routeId="m1";const DetailPage=require("../src/app/matches/[id]/page").default;
 await settle(()=>root.render(wrap(h(DetailPage))));
 assert.ok(document.querySelector(".match-awards").textContent.includes("Winning team"));
 assert.ok(document.querySelector(".match-awards").textContent.includes("Losing team"));
 const RecordsPage=require("../src/app/stats/page").default;
 await settle(()=>root.render(wrap(h(RecordsPage))));
 const record=[...document.querySelectorAll(".record")].find(el=>el.textContent.includes("Most Runner-up MVP Awards"));
 assert.equal(record.querySelector("h2").textContent,"1");assert.ok(record.textContent.includes("P2"));
 console.log("PASS Profile, match details/history and Lobby Records display the derived Runner-up award.");

 const LeaderboardPage=require("../src/app/leaderboard/page").default;
 await settle(()=>root.render(wrap(h(LeaderboardPage))));
 const headers=[...document.querySelectorAll("thead th")];
 const awardHeader=headers.findIndex(th=>th.textContent==="R-UP MVPS");
 assert.equal(headers[awardHeader-1].textContent,"MVPs");
 assert.equal(headers[awardHeader+1].textContent,"Current / Form");
 assert.equal(headers[awardHeader].querySelector("button"),null);
 const expected=require("../src/lib/stats").calculatePlayerStats(snapshot.players,snapshot.matches);
 const tableRows=()=>[...document.querySelectorAll("tbody tr")];
 assert.deepEqual(tableRows().map(tr=>tr.querySelector("a").getAttribute("href")),expected.map(s=>"/players/"+s.player.id));
 for(const row of tableRows()){
  const stat=expected.find(s=>"/players/"+s.player.id===row.querySelector("a").getAttribute("href"));
  assert.equal(row.children[awardHeader].textContent,String(stat.runnerUpMvpCount));
 }
 assert.ok(document.querySelector(".table-wrap table"));
 assert.ok(document.querySelector(".champion-row .rank.gold"));
 assert.equal(document.querySelectorAll("tbody .form").length,expected.length);
 await settle(()=>[...document.querySelectorAll("thead button")].find(b=>b.textContent==="Losses").click());
 assert.deepEqual(tableRows().map(tr=>tr.querySelector("a").getAttribute("href")),[...expected].sort((a,b)=>b.losses-a.losses||a.rank-b.rank).map(s=>"/players/"+s.player.id));
 console.log("PASS Leaderboard: adjacent derived Runner-up counts, existing sorting, champion and form indicators preserved.");
 const AdminPage=require("../src/app/admin/page").default;
 await settle(()=>root.render(wrap(h(AdminPage))));
 window.confirm=()=>true;
 assert.equal(document.querySelectorAll(".account-row").length,2);
 await press("Grant Match Manager");assert.equal(friendRole,"match_manager");
 await press("Revoke access");assert.equal(friendRole,"viewer");
 await press("Restore access");assert.equal(friendRole,"match_manager");
 console.log("PASS Owner grants, revokes and restores the friend, with no role control for the Owner.");
 await fill("league-name","Unsaved league");await fill("season","Unsaved season");const settingsDraft=values();
 await poll();await focus();assert.deepEqual(values(),settingsDraft);
 const PlayersPage=require("../src/app/players/page").default;
 await settle(()=>root.render(wrap(h(PlayersPage))));
 await settle(()=>[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Add player")).click());
 const inputs=[...document.querySelectorAll("form input")];inputs.forEach((el,i)=>el.id="player-field-"+i);
 await fill("player-field-0","Unsaved name");await fill("player-field-1","Unsaved alias");await fill("player-field-2","12345");await fill("player-field-3","987654321");
 const playerDraft=values();await poll();await focus();assert.deepEqual(values(),playerDraft);

 await fill("player-field-3","102");await submit();assert.ok(document.body.textContent.includes("already assigned"));
 await fill("player-field-3","987654321");await submit();assert.equal(snapshot.players.find(p=>p.nickname==="UNSAVED ALIAS").dotaAccountId,"987654321");
 snapshot.players=snapshot.players.filter(p=>p.nickname!=="UNSAVED ALIAS");await poll();
 sessionRole="viewer";await focus();
 await settle(()=>root.render(h(AuthProvider,null,h(LeagueProvider,null,h(PlayersPage)))));
 assert.equal(document.getElementById("player-dota-account"),null);assert.equal(document.querySelector(".player-management"),null);
 await settle(()=>root.render(h(AuthProvider,null,h(LeagueProvider,null,h(MatchForm)))));
 assert.equal(document.getElementById("import-dota-id"),null);assert.ok(!document.body.textContent.includes("Fetch Match"));
 sessionRole="admin";await focus();
 console.log("PASS Admin can save Dota Account IDs, duplicate mappings are rejected, and viewer sees no account/import controls.");
 console.log("PASS Player and league settings forms: unsaved values survive polling and focus.");
 const screenshotMatchId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
 snapshot.matches=[{...match,id:screenshotMatchId}];await poll();routeId=screenshotMatchId;
 const publicWrap=child=>h(AuthProvider,null,h(LeagueProvider,null,h(LeagueStatus,null,child)));
 await settle(()=>root.render(publicWrap(h(DetailPage))));
 sessionRole="match_manager";await focus();
 assert.ok(document.querySelector(".screenshot-dropzone"));
 assert.ok(document.body.textContent.includes("Edit match"));assert.ok(!document.body.textContent.includes("Delete match"));
 assert.ok(document.body.textContent.includes("Registered by Match Manager"));
 await settle(()=>root.render(publicWrap(h(AdminPage))));
 for(const title of ["My Activity","Add Player","Manual Entry","OpenDota Import","Replay Import","Enrich Existing Match","Manage Matches"])
   assert.ok(document.body.textContent.includes(title),title);
 assert.ok(!document.body.textContent.includes("User Management"));assert.equal(document.getElementById("league-name"),null);
 await settle(()=>root.render(publicWrap(h(EditPage))));
 for(const field of ["radiant0","dire2","winner"])assert.ok(!document.getElementById(field).disabled);
 assert.ok(!document.body.textContent.includes("Request correction"));
 await fill("winner","radiant");await fill("played-at","2026-11-05T10:30");
 assert.ok(document.body.textContent.includes("Issued rolls stay in history"));
 assert.ok(!document.getElementById("played-at").readOnly);
 assert.ok(!document.getElementById("mvp").disabled);
 await fill("duration","49");await poll();await focus();assert.equal(values().duration,"49");
 saveFailure=false;await submit();assert.equal(saved.p_match.durationMinutes,49);
 assert.equal(saved.p_match.winner,"radiant");
 await settle(()=>root.render(publicWrap(h(PlayersPage))));
 assert.equal(document.querySelector(".player-management"),null);
 await settle(()=>[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Add player")).click());
 await fill("player-name","Team member");await fill("player-nickname","p1");await submit();
 assert.match(document.body.textContent,/username is already registered/);
 await fill("player-nickname","Fresh");await fill("player-dota-account","113305");
 await poll();await focus();assert.equal(values()["player-nickname"],"Fresh");
 await submit();assert.equal(snapshot.players.find(p=>p.nickname==="FRESH").dotaAccountId,"113305");
 assert.equal(document.querySelector(".player-management"),null);
 await settle(()=>root.render(publicWrap(h(MatchForm,{key:"manager-shots"}))));
 const dropShots=async(id)=>settle(()=>{
   const event=new Event("drop",{bubbles:true,cancelable:true});
   Object.defineProperty(event,"dataTransfer",{value:{files:[{name:"game.png",type:"image/png",size:20},{name:"draft.jpg",type:"image/jpeg",size:22}]}});
   document.getElementById(id).parentElement.dispatchEvent(event);
 });
 await dropShots("manual-shots");await poll();await focus();
 assert.match(document.body.textContent,/game.png/);await press("Remove file 2");
 assert.ok(!document.body.textContent.includes("draft.jpg"));
 for(let i=0;i<5;i++){await fill("radiant"+i,"p"+i);await fill("dire"+i,"p"+(i+5));}
 await fill("winner","radiant");
 const realRpc=client.rpc;
 client.rpc=async(name,args)=>{
   if(name==="save_match"&&args.p_create)snapshot.matches.push(args.p_match);
   return realRpc(name,args);
 };
 screenshotMock.state.failUpload=true;
 await submit();assert.match(document.body.textContent,/Match saved/);
 assert.equal(document.querySelector("form"),null);
 screenshotMock.state.failUpload=false;screenshotMock.state.uploads=0;
 await settle(()=>root.render(publicWrap(h(MatchForm,{key:"manager-success"}))));
 await dropShots("manual-shots");
 for(let i=0;i<5;i++){await fill("radiant"+i,"p"+i);await fill("dire"+i,"p"+(i+5));}
 await fill("winner","dire");await submit();
 assert.equal(screenshotMock.state.rows.length,2);
 assert.ok(screenshotMock.state.rows.every(row=>row.match_id===snapshot.matches.at(-1).id));
 screenshotMock.state.rows=[];screenshotMock.state.objects.clear();screenshotMock.state.uploads=0;
 snapshot.matches=snapshot.matches.filter(m=>m.id===screenshotMatchId);client.rpc=realRpc;await poll();
 await settle(()=>root.render(publicWrap(h(MatchForm,{method:"enrich"}))));
 await replayDrop("test.json",JSON.stringify(exportData));
 assert.ok(document.getElementById("replay-target"));
 await dropShots("replay-shots");assert.ok(document.body.textContent.includes("draft.jpg"));
 assert.equal(document.querySelector(".replay-slot input[type=checkbox]"),null);
 await settle(()=>root.render(publicWrap(h(AdminPage))));
 sessionRole="viewer";await focus();assert.ok(!document.body.textContent.includes("My Activity"));
 assert.ok(document.body.textContent.includes("read-only access"));
 sessionRole="admin";await focus();await settle(()=>root.render(publicWrap(h(DetailPage))));
 console.log("PASS Manager dashboard, match controls, protected edits, drafts and revocation.");
 const screenshotSection=()=>document.querySelector(".match-screenshots");
 const choose=async files=>settle(()=>{const input=document.querySelector("#match-screenshot-files");Object.defineProperty(input,"files",{configurable:true,value:files});input.dispatchEvent(new Event("change",{bubbles:true}));});
 const picture=(type="image/png",size=20)=>({name:"screenshot.png",type,size});
 const click=async text=>settle(()=>[...screenshotSection().querySelectorAll("button")].find(b=>b.textContent===text||b.getAttribute("aria-label")===text).click());
 assert.ok(screenshotSection().textContent.includes("0 / 3 screenshots"));assert.ok(screenshotSection().textContent.includes("No screenshots attached yet."));
 assert.equal(document.querySelector("#match-screenshot-files").multiple,true);
 let browsed=false;const fileInput=document.querySelector("#match-screenshot-files");fileInput.click=()=>{browsed=true;};
 await settle(()=>document.querySelector(".screenshot-browse").click());assert.equal(browsed,true);
 await choose([picture("image/gif")]);assert.ok(screenshotSection().textContent.includes("Unsupported file type"));
 await choose([picture("image/png",10485761)]);assert.ok(screenshotSection().textContent.includes("10 MB or smaller"));
 assert.equal(screenshotMock.state.uploads,0);
 screenshotMock.state.hold=true;
 await choose([picture()]);assert.ok(screenshotSection().textContent.includes("Uploading..."));
 await choose([picture()]);assert.equal(screenshotMock.state.uploads,1);
 screenshotMock.state.hold=false;await settle(()=>screenshotMock.state.release());
 assert.ok(screenshotSection().textContent.includes("Upload complete"));assert.equal(document.querySelectorAll(".screenshot-card").length,1);
 assert.equal(document.querySelector(".screenshot-thumbnail img").getAttribute("loading"),"lazy");
 await settle(()=>{const event=new Event("drop",{bubbles:true,cancelable:true});Object.defineProperty(event,"dataTransfer",{value:{files:[picture("image/jpeg"),picture("image/webp")]}});document.querySelector(".screenshot-dropzone").dispatchEvent(event);});
 assert.equal(document.querySelectorAll(".screenshot-card").length,3);assert.ok(screenshotSection().textContent.includes("3 / 3 screenshots"));
 await choose([picture()]);assert.ok(screenshotSection().textContent.includes("up to 3"));assert.equal(screenshotMock.state.uploads,3);
 sessionRole="match_manager";await focus();
 const original=screenshotMock.state.rows[0].id;
 await settle(()=>{
   const el=document.getElementById("replace-"+original);
   Object.defineProperty(el,"files",{value:[picture("image/webp")]});
   el.dispatchEvent(new Event("change",{bubbles:true}));
 });
 assert.ok(screenshotSection().textContent.includes("Screenshot replaced."));
 assert.notEqual(screenshotMock.state.rows[0].id,original);assert.equal(screenshotMock.state.objects.size,3);
 let restoredScroll;window.scrollTo=(x,y)=>{restoredScroll=[x,y];};
 Object.defineProperty(window,"scrollY",{configurable:true,value:240});
 document.body.style.overflow="auto";document.documentElement.style.overflow="scroll";
 await settle(()=>document.querySelector('[aria-label="Open screenshot 1"]').click());assert.ok(document.querySelector("dialog[open]"));
 assert.equal(document.body.style.position,"fixed");assert.equal(document.body.style.top,"-240px");assert.equal(document.documentElement.style.overflow,"hidden");
 await settle(()=>document.querySelector("dialog img").click());assert.ok(document.querySelector("dialog[open]"));
 const key=async value=>settle(()=>document.querySelector("dialog").dispatchEvent(new dom.window.KeyboardEvent("keydown",{key:value,bubbles:true,cancelable:true})));
 await key("ArrowLeft");assert.ok(document.querySelector("dialog h2").textContent.includes("3 / 3"));
 await key("ArrowRight");assert.ok(document.querySelector("dialog h2").textContent.includes("1 / 3"));

 await click("Next screenshot");assert.ok(document.querySelector("dialog h2").textContent.includes("2 / 3"));
 await click("Previous screenshot");await click("Close preview");assert.equal(document.querySelector("dialog"),null);
 assert.equal(document.body.style.overflow,"auto");assert.equal(document.body.style.position,"");assert.equal(document.documentElement.style.overflow,"scroll");assert.deepEqual(restoredScroll,[0,240]);
 await settle(()=>document.querySelector('[aria-label="Open screenshot 1"]').click());await key("Escape");assert.equal(document.querySelector("dialog"),null);
 await settle(()=>document.querySelector('[aria-label="Open screenshot 1"]').click());await settle(()=>document.querySelector("dialog").click());assert.equal(document.querySelector("dialog"),null);assert.equal(document.body.style.position,"");

 await settle(()=>document.querySelector(".screenshot-thumbnail img").dispatchEvent(new Event("error")));assert.ok(screenshotSection().textContent.includes("Image unavailable"));
 await click("Remove screenshot 1");await click("Cancel removal");assert.equal(document.querySelectorAll(".screenshot-card").length,3);
 await click("Remove screenshot 1");await click("Confirm removal");assert.equal(document.querySelectorAll(".screenshot-card").length,2);assert.equal(screenshotMock.state.objects.size,2);
 screenshotMock.state.failUpload=true;await choose([picture()]);assert.ok(screenshotSection().textContent.includes("Upload failed"));assert.equal(document.querySelectorAll(".screenshot-card").length,2);screenshotMock.state.failUpload=false;
 screenshotMock.state.failInsert=true;await choose([picture()]);assert.equal(screenshotMock.state.objects.size,2);assert.equal(screenshotMock.state.rows.length,2);screenshotMock.state.failInsert=false;
 screenshotMock.state.failRemove=true;await click("Remove screenshot 1");await click("Confirm removal");assert.ok(screenshotSection().textContent.includes("cleanup is queued"));assert.equal(document.querySelectorAll(".screenshot-card").length,1);
 screenshotMock.state.failRemove=false;await poll();assert.equal(screenshotMock.state.pending.size,0);
 sessionRole="viewer";await focus();assert.equal(document.querySelector(".screenshot-dropzone"),null);assert.ok(![...screenshotSection().querySelectorAll("button")].some(b=>b.textContent.startsWith("Remove screenshot")));
 await settle(()=>document.querySelector('[aria-label="Open screenshot 1"]').click());assert.ok(document.querySelector("dialog[open]"));
 await settle(()=>document.querySelector("dialog").dispatchEvent(new Event("cancel",{cancelable:true})));assert.equal(document.querySelector("dialog"),null);
 sessionRole=null;await settle(()=>authEvent("SIGNED_OUT"));assert.equal(document.querySelector(".screenshot-dropzone"),null);assert.equal(document.querySelectorAll(".screenshot-card").length,1);
 console.log("PASS Screenshots: public gallery/lightbox, admin controls, multi-file browse/drop, validation, duplicate guard, upload/removal states and cleanup retry.");
 await settle(()=>document.querySelector('[aria-label="Open screenshot 1"]').click());
 await settle(()=>root.unmount());
 assert.equal(document.body.style.overflow,"auto");assert.equal(document.body.style.position,"");assert.equal(document.documentElement.style.overflow,"scroll");
 console.log("PASS Fullscreen lightbox: arrow wrapping, Escape, backdrop/image clicks, scroll locking and restoration on close/unmount.");
})().catch(e=>{console.error(e);process.exitCode=1;});
