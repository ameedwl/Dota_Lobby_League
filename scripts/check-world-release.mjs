// Verify the browser and server outputs, plus the files traced for runtime delivery.
import {readdir,readFile} from "node:fs/promises"
import {join} from "node:path"

if(process.env.VERCEL==="1"||process.env.VERIFY_WORLD_RELEASE==="1"){
 const markers=["local-test-only","127.0.0.1:54544","127.0.0.1:34517","local-authorization",
   "@local.invalid","Kael Voss","Mira Vale","seedPlayers","seedMatches",
   "test-world-browser.cjs","scripts/test-worlds.mjs","scripts/local-worlds.cjs","supabase/seed.sql",
   "scripts/fixtures/replay.json","src/lib/fixtures.ts"]
 let count=0,configured=false
 for(const dir of [".next/static",".next/server","public"]){
  for(const file of await readdir(dir,{recursive:true})){
   if(!/\.(?:js|mjs|cjs|map|html?|rsc|json|txt|sql)$/i.test(file))continue
   const content=await readFile(join(dir,file),"utf8")
   // supabase-js includes the literal key prefix in its own validation logic.
   if(/sb_secret_[A-Za-z0-9_-]{16,}/.test(content)||markers.some(value=>content.includes(value)))
     throw Error("Local fixture or secret marker in "+join(dir,file))
   if(dir===".next/static" && content.includes("https://rluedyfnuxpkauzzlmgb.supabase.co"))configured=true
   count++
  }
 }
 if(!configured)throw Error("Expected Supabase URL missing from client output")
 console.log("Checked "+count+" release files for fixture markers and verified the public project URL.")
}
