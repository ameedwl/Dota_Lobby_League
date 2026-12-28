import {WorldIndex} from "@/components/worlds/index"
import {Experience} from "@/components/worlds/experience"
export default async function Event({params}:{params:Promise<{id:string}>}){
 const {id}=await params
 if(["upcoming","active","history","completed"].includes(id))return <WorldIndex tab={id}/>
 if(!/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id))return <p>Event unavailable</p>
 return <Experience key={id} id={id}/>
}
