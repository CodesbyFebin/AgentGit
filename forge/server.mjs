import http from 'node:http';
import {browse} from './browse.mjs';
import {spawn,execFileSync} from 'node:child_process';
import {mkdirSync,existsSync,realpathSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {timingSafeEqual,createHash} from 'node:crypto';
import {pipeline} from 'node:stream';
const root=resolve(process.env.AG_GIT_ROOT||'./git-data'); mkdirSync(root,{recursive:true,mode:0o700});
const secret=process.env.AG_GIT_TOKEN;if(!secret||secret.length<32)throw Error('AG_GIT_TOKEN must contain at least 32 characters');
const hash=x=>createHash('sha256').update(x).digest();
const valid=x=>/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(x);
const git=(args)=>execFileSync('git',args,{encoding:'utf8',timeout:10000,maxBuffer:1024*1024});
const json=(res,status,obj)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(obj));};
const server=http.createServer(async (req,res)=>{try{
const auth=req.headers.authorization||'';let token='';if(auth.startsWith('Bearer '))token=auth.slice(7);else if(auth.startsWith('Basic '))token=Buffer.from(auth.slice(6),'base64').toString().split(':').slice(1).join(':');
if(!timingSafeEqual(hash(token),hash(secret))){res.setHeader('WWW-Authenticate','Basic realm="AgentGit"');return json(res,401,{error:'unauthorized'});}
const url=new URL(req.url,'http://localhost');const parts=url.pathname.split('/').filter(Boolean);
if(parts[0]==='api'&&parts[1]==='repos'&&parts.length===4&&valid(parts[2])&&valid(parts[3])){const dir=join(root,parts[2],parts[3]+'.git');if(req.method==='PUT'){if(existsSync(dir))return json(res,409,{error:'exists'});mkdirSync(join(root,parts[2]),{recursive:true});git(['init','--bare','--initial-branch=main',dir]);git(['--git-dir='+dir,'config','http.receivepack','true']);git(['--git-dir='+dir,'config','receive.denyNonFastForwards','true']);return json(res,201,{repository:parts.slice(2).join('/')});}if(req.method==='GET'&&existsSync(dir))return json(res,200,{refs:git(['--git-dir='+dir,'for-each-ref','--format=%(objectname) %(refname)']).trim().split('\n').filter(Boolean)});return json(res,404,{error:'not_found'});}
if(parts.length===5&&parts[0]==='api'&&parts[1]==='repos'&&req.method==='GET'){try{return json(res,200,await browse(root,parts[2],parts[3],parts[4],url.searchParams));}catch{return json(res,400,{error:'repository_query_failed'});}}
const m=/^\/([A-Za-z0-9][A-Za-z0-9_-]{0,63})\/([A-Za-z0-9][A-Za-z0-9_-]{0,63})\.git\/(info\/refs|git-upload-pack|git-receive-pack)$/.exec(url.pathname);if(!m)return json(res,404,{error:'not_found'});
const dir=join(root,m[1],m[2]+'.git');if(!existsSync(dir)||!realpathSync(dir).startsWith(realpathSync(root)+'/'))return json(res,404,{error:'not_found'});
if(m[3]==='info/refs'?(req.method!=='GET'||!['git-upload-pack','git-receive-pack'].includes(url.searchParams.get('service'))):req.method!=='POST')return json(res,405,{error:'method_or_service'});
const child=spawn('git',['http-backend'],{env:{...process.env,GIT_PROJECT_ROOT:root,GIT_HTTP_EXPORT_ALL:'1',PATH_INFO:url.pathname,QUERY_STRING:url.search.slice(1),REQUEST_METHOD:req.method,CONTENT_TYPE:req.headers['content-type']||'',CONTENT_LENGTH:req.headers['content-length']||'',REMOTE_USER:'forge',HTTP_GIT_PROTOCOL:req.headers['git-protocol']||''},stdio:['pipe','pipe','ignore']});
let buf=Buffer.alloc(0),started=false;child.stdout.on('data',chunk=>{if(started){if(!res.write(chunk)){child.stdout.pause();res.once('drain',()=>child.stdout.resume());}return;}buf=Buffer.concat([buf,chunk]);const i=buf.indexOf('\r\n\r\n');if(i<0){if(buf.length>65536)child.kill();return;}let status=200;const headers={};for(const line of buf.subarray(0,i).toString().split('\r\n')){const j=line.indexOf(':');if(j<0)continue;const k=line.slice(0,j),v=line.slice(j+1).trim();if(k.toLowerCase()==='status')status=parseInt(v);else headers[k]=v;}res.writeHead(status,headers);started=true;res.write(buf.subarray(i+4));buf=Buffer.alloc(0);});child.on('error',()=>{if(!started)json(res,502,{error:'git_backend'});else res.destroy();});child.on('close',()=>{if(!started&&!res.headersSent)json(res,502,{error:'git_backend'});else res.end();});res.on('close',()=>child.kill());pipeline(req,child.stdin,()=>{});
}catch{if(!res.headersSent)json(res,500,{error:'internal'});else res.destroy();}});server.requestTimeout=120000;server.listen(Number(process.env.AG_GIT_PORT||3001),process.env.AG_GIT_HOST||'127.0.0.1');
