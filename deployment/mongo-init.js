/* global Mongo, quit, sleep, print */

// mongosh, on the private compose network. All credentials come from its environment.
const rootUser=process.env.MONGO_ROOT_USER,rootPassword=process.env.MONGO_ROOT_PASSWORD
const appUser=process.env.MONGO_APP_USER,appPassword=process.env.MONGO_APP_PASSWORD,database=process.env.MONGO_APP_DB
if(!rootUser||!rootPassword||!appUser||!appPassword||rootUser===appUser||rootPassword===appPassword||database!=='yesgym_dev')quit(1)
let conn
for(let i=0;i<90;i++){
  try{
    conn=new Mongo('mongodb://'+encodeURIComponent(rootUser)+':'+encodeURIComponent(rootPassword)+'@mongo:27017/admin?directConnection=true&authSource=admin&serverSelectionTimeoutMS=2000')
    if(conn.getDB('admin').runCommand({ping:1}).ok)break
  }catch{conn=null}
  sleep(2000)
}
if(!conn)quit(1)
const admin=conn.getDB('admin')
try{if(!admin.runCommand({replSetGetStatus:1}).ok)throw new Error('Replica set not initialized')}catch{
  const result=admin.runCommand({replSetInitiate:{_id:'yesgym-local-rs',members:[{_id:0,host:'mongo:27017'}]}})
  if(!result.ok&&result.codeName!=='AlreadyInitialized')quit(1)
}
let primary=false
for(let i=0;i<90;i++){
  try{if(admin.runCommand({hello:1}).isWritablePrimary){primary=true;break}}catch{}
  sleep(2000)
}
if(!primary)quit(1)
const db=conn.getDB(database)
if(!db.getUser(appUser))db.createUser({user:appUser,pwd:appPassword,roles:[{role:'readWrite',db:database}]})
else if(db.getUser(appUser).roles.length!==1||!db.getUser(appUser).roles.some(r=>r.role==='readWrite'&&r.db===database))quit(1)
// Do not rotate an existing account implicitly. Verify the supplied app credentials.
try{
  const app=new Mongo('mongodb://'+encodeURIComponent(appUser)+':'+encodeURIComponent(appPassword)+'@mongo:27017/'+database+'?authSource='+database+'&directConnection=true')
  if(!app.getDB(database).runCommand({ping:1}).ok)quit(1)
}catch{quit(1)}
print('Private replica set and scoped development account ready.')
