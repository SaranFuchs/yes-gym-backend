export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint,json,expectedVersion} from '@/lib/http.js'
import {startDraftInput,draftEditInput,draftDiscardInput} from '@/lib/validation.js'
import {idempotencyRequest} from '@/repositories/domain.js'
import {getDraft,startDraft,saveDraft,discardDraft} from '@/services/workouts.js'
export const GET=endpoint({privateRoute:true},async({auth,params})=>json(await getDraft(auth,params.gymId)))
export const POST=endpoint({privateRoute:true,schema:startDraftInput},async({auth,params,request,input})=>json(await startDraft(auth,params.gymId,input,idempotencyRequest(request)),201))
export const PATCH=endpoint({privateRoute:true,schema:draftEditInput,bodyLimit:1048576},async({auth,params,request,input})=>json(await saveDraft(auth,params.gymId,input,expectedVersion(request))))
export const DELETE=endpoint({privateRoute:true,schema:draftDiscardInput},async({auth,params,request,input})=>json(await discardDraft(auth,params.gymId,input.draftId,expectedVersion(request))))
