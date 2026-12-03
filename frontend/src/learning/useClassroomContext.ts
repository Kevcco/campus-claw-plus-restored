import { useEffect, useState } from 'react'
import type { Principal } from '../auth/client'
import type { LearningClient } from './client'
import type { ClassroomContext } from './journeys'

export function useClassroomContext(client:LearningClient,principal:Principal|undefined,enabled:boolean){
 const owner=principal?[principal.user_id,principal.class_id,principal.session_id,principal.session_version].join(':'):''
 const [state,setState]=useState<{owner:string;value?:ClassroomContext;failed:boolean}>(),[revision,retry]=useState(0)
 useEffect(()=>{
  if(!enabled||!principal)return
  const c=new AbortController();setState(undefined)
  void client.workspace.journeys.context(c.signal).then(value=>{if(!c.signal.aborted){if(value.current_class.id!==principal.class_id||principal.role==='student'&&(value.classes.length!==1||value.classes[0].id!==principal.class_id))throw new Error();setState({owner,value,failed:false})}}).catch(()=>{if(!c.signal.aborted)setState({owner,failed:true})})
  return()=>c.abort()
 },[client,owner,enabled,revision])
 return {value:enabled&&state?.owner===owner?state.value:undefined,failed:enabled&&state?.owner===owner&&state.failed,retry:()=>retry(n=>n+1)}
}
