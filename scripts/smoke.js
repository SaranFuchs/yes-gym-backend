import {parseArgs} from 'node:util'
const {values}=parseArgs({options:{origin:{type:'string'},environment:{type:'string'}},strict:true})
try{
  const url=new URL(values.origin??'')
  const local=['localhost','127.0.0.1'].includes(url.hostname)
  if(url.origin!==values.origin||!['test','dev','production'].includes(values.environment)||url.protocol!=='https:'&&!(local&&url.protocol==='http:'&&values.environment!=='production'))throw new Error('Explicit safe origin required.')
  async function get(path){
    return fetch(url.origin+path,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})
  }
  const health=await get('/api/v1/health')
  if(!health.ok||(await health.json()).data?.status!=='ready'||!health.headers.get('cache-control')?.includes('no-store'))throw new Error('Health check failed.')
  const privateResponse=await get('/api/v1/me/dashboard')
  if(privateResponse.status!==401||!privateResponse.headers.get('cache-control')?.includes('no-store'))throw new Error('Unauthenticated private route not safely rejected.')
  const deep=await get('/workout')
  if(!deep.ok||!deep.headers.get('content-type')?.includes('text/html')||!(await deep.text()).includes('Yes Gym'))throw new Error('Frontend SPA rewrite failed.')
  const manifest=await get('/manifest.webmanifest')
  if(!manifest.ok||(await manifest.json()).name!=='Yes Gym')throw new Error('Manifest unavailable.')
  const worker=await get('/sw.js')
  if(!worker.ok||!(await worker.text()).includes('yes-gym-static-'))throw new Error('Service worker unavailable.')
  console.log('Smoke passed: health, no-store unauthenticated private route, SPA rewrite, manifest and worker. No account data read.')
}catch{console.error('Smoke failed. Verify the explicit frontend origin, backend rewrite, service health, and static PWA assets.');process.exitCode=1}
