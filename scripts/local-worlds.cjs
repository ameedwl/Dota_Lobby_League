/* eslint-disable @typescript-eslint/no-require-imports */
// Local-only browser fixture. Closed by default to any non-loopback target.
const path = require("node:path")
const {spawnSync} = require("node:child_process")
const fs = require("node:fs")
const url = "http://127.0.0.1:54544"
const root = path.join(__dirname,"..")
const chunks = path.join(root,".next","static","chunks")
if (!fs.existsSync(chunks) || !fs.readdirSync(chunks,{recursive:true}).some(name=>
 name.endsWith(".js") && fs.readFileSync(path.join(chunks,name),"utf8").includes(url))) {
 console.error("Build with the local environment in WORLD-EVENTS.md before opening the fixture.")
 process.exit(1)
}
const env = {...process.env, NEXT_PUBLIC_SUPABASE_URL:url, NEXT_PUBLIC_SUPABASE_ANON_KEY:"local-test-only",
 NEXT_TELEMETRY_DISABLED:"1",WORLD_BROWSER:"1",WORLD_PREVIEW:process.argv.includes("--preview")?"1":"0"}
const result = spawnSync(process.execPath,["scripts/test-worlds.mjs"],{env,cwd:root,stdio:"inherit"})
process.exitCode = result.status ?? 1
