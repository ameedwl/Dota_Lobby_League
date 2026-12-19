"use client";
import Link from "next/link";
import { useAuth } from "@/lib/auth";
export function AdminGate({children,matches=false}:{children:React.ReactNode;matches?:boolean}){
 const {ready,isAdmin,canManageMatches,user,configured,error}=useAuth();
 if(!configured)return <div className="empty">Supabase setup is required before signing in.</div>;
 if(!ready)return <div className="empty" role="status">Checking permissions…</div>;
 if(!(matches?canManageMatches:isAdmin))return <div className="empty"><h1>{matches?"Match management access required":"Administrator access required"}</h1><p>{user?"Your account has read-only access.":"Sign in with an authorized league account."}</p><Link className="button secondary" href={user?"/":"/login"}>{user?"View league":"Login"}</Link></div>;
 return <>{error&&<div className="alert" role="alert">{error}</div>}{children}</>;
}

