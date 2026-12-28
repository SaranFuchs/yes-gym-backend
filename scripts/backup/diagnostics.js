// Never print tool stderr, a URI, an assertion payload, or a raw Mongo error.
// Classify known problems into fixed diagnostic text instead.
const tools=new Set(['age','age-keygen','mongodump','mongorestore'])
const systemCodes=new Set(['ENOENT','EACCES','EPERM','ETIMEDOUT','ECONNREFUSED','EADDRINUSE','EPIPE','ERR_STREAM_PREMATURE_CLOSE','Z_DATA_ERROR','ENOSPC','ERR_CHILD_PROCESS_STDIO_MAXBUFFER'])
const signals=new Set(['SIGTERM','SIGKILL','SIGINT','SIGHUP','SIGPIPE'])
export class BackupError extends Error {}
export function classifyToolStderr(stderr=''){
  const value=String(stderr)
  if(/(?:docker daemon|docker API|docker\.sock|cannot connect to the docker|error during connect)/i.test(value))return 'Docker daemon unavailable'
  if(/(?:executable file not found|command not found|no such file or directory|not found in \$PATH)/i.test(value))return 'tool or required file not found'
  if(/(?:authentication failed|auth error|not authorized|unauthorized)/i.test(value))return 'database authentication or authorization failed'
  if(/(?:server selection|connection refused|connection timed out|no reachable servers|topology|i\/o timeout)/i.test(value))return 'database connection or replica-set selection failed'
  if(/(?:replica set|replicaset|not primary|not writable primary)/i.test(value))return 'replica-set state or name mismatch'
  if(/(?:permission denied|operation not permitted|access denied)/i.test(value))return 'filesystem or process permission denied'
  if(/(?:unknown flag|unknown option|unrecognized option|conflicting|incompatible|cannot specify|invalid option|error parsing command line)/i.test(value))return 'invalid or incompatible command options'
  if(/(?:config(?:uration)? file|error parsing config|invalid config|yaml)/i.test(value))return 'database tools config file problem'
  if(/(?:no identity matched|incorrect identity|invalid recipient|failed to decrypt|failed to encrypt)/i.test(value))return 'age encryption or authentication failed'
  if(/(?:duplicate key|E11000)/i.test(value))return 'duplicate key during restore'
  if(/(?:index|createIndexes)/i.test(value))return 'index operation failed'
  if(/(?:invalid archive|archive corruption|unexpected EOF|gzip|corrupted)/i.test(value))return 'archive or compression error'
  return 'tool failed; raw output withheld'
}
export class BackupToolError extends Error {
  constructor(tool,{status,signal,code,stderr}={}){
    const name=tools.has(tool)?tool:'backup tool'
    const parts=[name+' failed']
    if(Number.isInteger(status)&&status>=0&&status<=255)parts.push('exit '+status)
    if(signals.has(signal))parts.push(signal)
    if(systemCodes.has(code))parts.push(code)
    parts.push(systemCodes.has(code)&&code==='ENOENT'?'tool not installed':classifyToolStderr(stderr))
    super(parts.join('; ')+'.')
    this.name='BackupToolError'
    this.killed=signal==='SIGTERM'||signal==='SIGKILL'
  }
}
export function describeBackupFailure(error){
  // BackupError is used only for fixed, locally authored messages.
  if(error instanceof BackupError||error instanceof BackupToolError)return error.message
  if(error?.code==='ERR_ASSERTION')return 'Synthetic assertion failed at the reported phase.'
  if(systemCodes.has(error?.code))return 'System failure: '+error.code+'.'
  const name=error?.name
  if(['MongoServerError','MongoServerSelectionError','MongoNetworkError','MongoNetworkTimeoutError','MongoNotConnectedError','MongoBulkWriteError'].includes(name)){
    const code=Number.isSafeInteger(error.code)?' (code '+error.code+')':''
    return name+code+'. Database details withheld.'
  }
  if(name==='SyntaxError')return 'Invalid JSON or configuration syntax.'
  return 'Unexpected failure at the reported phase; raw details withheld.'
}
