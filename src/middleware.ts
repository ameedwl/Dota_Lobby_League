import { NextResponse, type NextRequest } from "next/server"
import { officialOrigin } from "./lib/domain"

// Supabase can also fall back to the site root with OAuth parameters.
const authParams = ["code", "state", "access_token", "refresh_token", "id_token",
  "provider_token", "error", "error_code", "error_description"]

export function middleware(request: NextRequest) {
  const host = request.headers.get("host")?.toLowerCase().split(":")[0]
  if (host !== "dota-lobby-league-peiy.vercel.app") return NextResponse.next()

  const { pathname, search, searchParams } = request.nextUrl
  const headers = { "Referrer-Policy": "no-referrer" }
  if (/^\/auth\/discord(?:\/|$)/i.test(pathname) || authParams.some(key => searchParams.has(key))) {
    // The PKCE verifier belongs to the old origin. Start fresh and override
    // any OAuth fragment the browser would otherwise inherit on redirect.
    return NextResponse.redirect(officialOrigin + "/login#discord", {
      status: 303,
      headers: { ...headers, "Cache-Control": "private, no-store" }
    })
  }

  const target = new URL(officialOrigin)
  target.pathname = pathname
  target.search = search
  return NextResponse.redirect(target, { status: 308, headers })
}
