import assert from "node:assert/strict"
import { describe, it } from "vitest"
import { NextRequest } from "next/server"
import { middleware } from "./middleware"

const old = "dota-lobby-league-peiy.vercel.app"
const official = "https://dota-lobby-league.vercel.app"
function request(host: string, path: string, forwarded = host) {
  return middleware(new NextRequest("https://" + host + path, {
    headers: {host, "x-forwarded-host": forwarded}
  }))
}

describe("Production domain", () => {
  it("permanently redirects old links to a fixed origin with the original path and query", () => {
    for (const path of ["/", "/login", "/events/12345678-1234-1234-1234-123456789012?tab=a%20b&n=1&n=2", "/matches", "//example.org/path"]) {
      const response = request(old, path, "example.org")
      assert.equal(response.status, 308)
      assert.equal(response.headers.get("location"), official + path)
    }
  })

  it("discards the old callback and credential-bearing fallback URLs", () => {
    for (const path of ["/auth/discord", "/auth/discord/?code=old&next=https://example.org", "/auth/discord?error=denied", "/?code=old", "/?access_token=old"]) {
      const response = request(old, path)
      assert.equal(response.status, 303)
      assert.equal(response.headers.get("location"), official + "/login#discord")
      assert.match(response.headers.get("cache-control") ?? "", /no-store/)
      assert.equal(response.headers.get("referrer-policy"), "no-referrer")
    }
  })

  it("leaves other hosts and their own callbacks untouched", () => {
    for (const host of [new URL(official).host, "localhost:3000", "127.0.0.1:3000", "dota-lobby-league-peiy-git-demo.vercel.app", old + ".example.org"]) {
      for (const path of ["/login", "/events", "/auth/discord?code=own"]) {
        assert.equal(request(host, path, old).headers.get("x-middleware-next"), "1")
      }
    }
  })
})
