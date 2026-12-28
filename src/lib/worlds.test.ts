import {describe,it} from "vitest"
import assert from "node:assert/strict"
import {eventPath,joining,preferences,scenePhase,status,type World} from "./worlds"
import type {LobbyMatch} from "./types"

describe("World Events",()=>{
 const now=Date.UTC(2027,0,1)
 const event={opens:new Date(now).toISOString(),closes:new Date(now+1000).toISOString(),count:0,capacity:10,status:"upcoming",confirmed:false} as World
 it("keeps the callback inside Events",()=>{
  const path="/events/12345678-1234-1234-1234-123456789012"
  assert.equal(eventPath(path),path)
  for(const value of [null,"//example.org","/admin","/events/../admin","/events?to=/admin","https://example.org/events"])assert.equal(eventPath(value),"/events")
 })
 it("uses a half-open registration window and respects locks",()=>{
  assert.equal(joining(event,now-1),false)
  assert.equal(joining(event,now),true)
  assert.equal(joining(event,now+1000),false)
  assert.equal(joining({...event,confirmed:true},now),false)
  assert.equal(joining({...event,status:"postponed"},now),false)
  assert.equal(status({...event,status:"open",count:10},now),"Registration full")
 })
 it("suggests only recorded roles for this player",()=>{
  const games=[undefined,2,5,5,1,2,5].map(confirmedPosition=>({participants:[{playerId:"a",confirmedPosition},{playerId:"b",confirmedPosition:3}]})) as LobbyMatch[]
  assert.deepEqual(preferences(games,"a"),[5,2,1])
  assert.deepEqual(preferences(games,"new"),[])
 })
 it("distinguishes dormant, filling, full, leading and winning environments",()=>{
  assert.equal(scenePhase(event,now-1),0)
  assert.equal(scenePhase(event,now),1)
  assert.equal(scenePhase({...event,count:9},now),2)
  assert.equal(scenePhase({...event,count:10},now),3)
  for(const [i,wins] of [[1,1],[1,0],[0,1]].entries())assert.equal(scenePhase({...event,status:"playing",wins},now),4+i)
  assert.equal(scenePhase({...event,winner:"radiant"},now),7)
  assert.equal(scenePhase({...event,winner:"dire"},now),8)
 })
})
