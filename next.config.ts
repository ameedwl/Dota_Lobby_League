import type { NextConfig } from "next";

// Hosted builds must use the league's public client and a clean build.
// Local Playwright fixtures use a loopback endpoint in a separate build.
if (process.env.VERCEL === "1" || process.env.VERIFY_WORLD_RELEASE === "1") {
  const ref = "rluedyfnuxpkauzzlmgb";
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  let publicKey = /^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(key);
  if (!publicKey && key.split(".").length === 3) {
    try {
      const claims = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString());
      publicKey = claims.role === "anon" && claims.ref === ref && claims.exp > Date.now()/1000;
    } catch { publicKey = false; }
  }
  if (url !== `https://${ref}.supabase.co` || !publicKey ||
      process.env.WORLD_PREVIEW || process.env.WORLD_BROWSER || process.env.WORLD_SMOKE ||
      (process.env.VERCEL && process.env.NEXT_FONT_GOOGLE_MOCKED_RESPONSES)) {
    throw new Error("Invalid hosted Lobby Legends configuration. Check the project URL, public key and local-only flags.");
  }
}

const nextConfig: NextConfig = {
  outputFileTracingRoot: process.cwd(),
};

export default nextConfig;
