
import {ActiveRewardsBanner} from "@/components/rewards";
import {AdminGate} from "@/components/admin-gate";
import { MatchForm } from "@/components/match-form";
import { PageHeader } from "@/components/ui";
export default async function Page({searchParams}:{searchParams:Promise<{method?:string;event?:string}>}) {
  const {method,event}=await searchParams;
  return <AdminGate matches><><PageHeader eyebrow="Record a battle" title="Add Match" description="Assemble two complete squads, declare the victor, and commit the battle to league history."/><ActiveRewardsBanner/><MatchForm key={`${method}-${event}`} method={method} eventId={event}/></></AdminGate>;
}

