import { FlatCompat } from "@eslint/eslintrc";
const compat = new FlatCompat({ baseDirectory: import.meta.dirname });
const config = [{ ignores: ["Dota_2_3D_Event/**", "tools/dota-replay-assistant/**", "public/veil/**", ".next/**", ".next-build/**", "out/**", "next-env.d.ts"] }, ...compat.extends("next/core-web-vitals", "next/typescript")];
export default config;
