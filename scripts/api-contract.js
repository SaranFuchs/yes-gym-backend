import {readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {join,relative} from 'node:path'
import {z} from 'zod'
import {fileURLToPath} from 'node:url'
import * as validation from '../src/lib/validation.js'
const root=fileURLToPath(new URL('../src/app/api/v1/',import.meta.url)),docPath=new URL('../docs/implemented-api.json',import.meta.url)
const document=JSON.parse(readFileSync(docPath))
const inventory=new Set()
function visit(dir){
  for(const e of readdirSync(dir,{withFileTypes:true})){
    const path=join(dir,e.name)
    if(e.isDirectory()){visit(path);continue}
    if(e.name!=='route.js')continue
    const route='/'+relative(root,dir).replaceAll(/\[([^\]]+)\]/g,'{$1}')
    const source=readFileSync(path,'utf8')
    for(const m of source.matchAll(/export const (GET|POST|PUT|PATCH|DELETE)\s*=\s*endpoint\(\{([^}]*)\}/g)){
      const method=m[1].toLowerCase(),operation=document.paths[route]?.[method]
      if(!operation)throw new Error('Missing API operation: '+method+' '+route)
      inventory.add(method+' '+route)
      const schema=m[2].match(/\bschema:\s*(\w+)/)?.[1]
      if(schema){
        if(!validation[schema])throw new Error('Missing validation schema: '+schema)
        const { $schema:ignored,...jsonSchema }=z.toJSONSchema(validation[schema],{io:'input',unrepresentable:'any'})
        void ignored
        operation.requestBody={required:true,content:{'application/json':{schema:jsonSchema}}}
      }
    }
  }
}
visit(root)
for(const [path,methods] of Object.entries(document.paths))for(const method of Object.keys(methods))if(!inventory.has(method+' '+path))throw new Error('Stale API operation: '+method+' '+path)
document.info.version=JSON.parse(readFileSync(new URL('../package.json',import.meta.url))).version
document.info.description='Implemented operation inventory and generated structural JSON request schemas. The normative response contracts and additional domain restrictions are in docs/spec-v1.1/API_SPECIFICATION.md; server validation and business rules remain authoritative.'
const output=JSON.stringify(document,null,2)+'\n'
if(process.argv.includes('--check')){
  if(readFileSync(docPath,'utf8')!==output)throw new Error('API inventory is stale; run npm run api:contract.')
}else writeFileSync(docPath,output)
console.log('Verified',inventory.size,'operations and generated request schemas.')
