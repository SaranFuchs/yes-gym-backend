import { randomUUID } from 'node:crypto'
import { ZodError } from 'zod'
import { ApiError, unavailable, unauthorized } from './errors.js'
import { readConfig } from './config.js'
import { connectDatabase } from './db.js'
import { authenticate, validateCsrf, readCookie } from './session.js'
import { rateLimit } from './rate-limit.js'
const BASE_HEADERS = {'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'}
export function json(data,status=200,headers={}) {
  return Response.json({data},{status,headers:{...BASE_HEADERS,...headers}})
}
export function assertMutation(request,config) {
  if (request.headers.get('origin') !== config.APP_ORIGIN) throw new ApiError(403,'ORIGIN_INVALID','Request origin is not allowed.')
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new ApiError(400,'VALIDATION_ERROR','JSON content type is required.')
  if (config.MAINTENANCE_MODE) throw new ApiError(503,'MAINTENANCE','Saving is temporarily paused for maintenance.')
}
export async function readBody(request,schema,limit=256*1024) {
  const length = Number(request.headers.get('content-length') || 0)
  if (length > limit) throw new ApiError(413,'BODY_TOO_LARGE','Request is too large.')
  if (!request.body) throw new ApiError(400,'VALIDATION_ERROR','A JSON body is required.')
  const reader = request.body.getReader()
  const chunks = []; let bytes = 0
  try {
    for (;;) {
      const {done,value} = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > limit) { await reader.cancel(); throw new ApiError(413,'BODY_TOO_LARGE','Request is too large.') }
      chunks.push(Buffer.from(value))
    }
  } finally { reader.releaseLock() }
  let parsed
  try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw new ApiError(400,'VALIDATION_ERROR','A valid JSON body is required.') }
  return schema.parse(parsed)
}
export function expectedVersion(request) {
  const raw=request.headers.get('if-match'), match=raw?.match(/^"(\d+)"$/)
  if (!match || !Number.isSafeInteger(Number(match[1]))) throw new ApiError(400,'VALIDATION_ERROR','A valid resource version is required.')
  return Number(match[1])
}
function errorResponse(error,id) {
  let safe = error
  if (error instanceof ZodError) safe=new ApiError(400,'VALIDATION_ERROR','Review the highlighted fields.',Object.fromEntries(error.issues.map(i=>[i.path.join('.')||'request','Invalid value.'])))
  if (!(safe instanceof ApiError)) {
    // Never log DB errors, request bodies, token URLs, or PII.
    safe = error?.code === 11000 ? new ApiError(409,'CONFLICT','The requested change conflicts with existing data.') : unavailable()
  }
  return Response.json({error:{code:safe.code,message:safe.message,fields:safe.fields,requestId:id}},{status:safe.status,headers:{...BASE_HEADERS,...safe.headers,'X-Request-Id':id}})
}
export function endpoint({privateRoute=false,schema,bodyLimit},handler) {
  return async (request,context) => {
    const id=randomUUID()
    try {
      const config=readConfig()
      const mutation=!['GET','HEAD','OPTIONS'].includes(request.method)
      if (mutation) assertMutation(request,config)
      const input=schema ? await readBody(request,schema,bodyLimit) : undefined
      if(privateRoute&&!readCookie(request,config)) throw unauthorized()
      await connectDatabase(config)
      let auth
      if (privateRoute) {
        auth=await authenticate(request,config)
        if(mutation) validateCsrf(request,config,auth)
        await rateLimit(config,mutation?'authenticated-write':'authenticated-read',String(auth.user._id),mutation?120:240,60000)
      }
      const response=await handler({request,config,auth,input,params:await context?.params})
      response.headers.set('X-Request-Id',id)
      return response
    } catch(error) { return errorResponse(error,id) }
  }
}
