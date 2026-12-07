import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {realpath} from 'node:fs/promises';
import {join,sep} from 'node:path';
const run=promisify(execFile);
export async function browse(root,owner,repo,operation,query){
 const valid=x=>/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(x);
 if(!valid(owner)||!valid(repo))throw new Error('invalid repository');
 const base=await realpath(root),dir=await realpath(join(base,owner,repo+'.git'));
 if(!dir.startsWith(base+sep))throw new Error('invalid repository');
 const git=async args=>(await run('git',['--git-dir='+dir,...args],{timeout:5000,maxBuffer:2*1024*1024,encoding:'buffer'})).stdout;
 const ref=query.get('ref')||'HEAD';
 if(!/^(HEAD|[a-f0-9]{40,64}|refs\/(heads|tags)\/[A-Za-z0-9_./-]+)$/.test(ref))throw new Error('invalid ref');
 if(operation==='refs')return {refs:(await git(['for-each-ref','--format=%(objectname) %(refname)'])).toString().trim().split('\n').filter(Boolean)};
 const commit=(await git(['rev-parse','--verify','--end-of-options',ref+'^{commit}'])).toString().trim();
 if(operation==='history')return {commit,commits:(await git(['rev-list','--max-count=50',commit])).toString().trim().split('\n').filter(Boolean)};
 if(operation==='tree')return {commit,entries:(await git(['ls-tree','-z',commit])).toString().split('\0').filter(Boolean).map(line=>{const i=line.indexOf('\t');const [mode,type,oid]=line.slice(0,i).split(' ');return {mode,type,oid,path:line.slice(i+1)};})};
 if(operation==='blob'){const path=query.get('path');if(!path||path.startsWith('/')||path.split('/').some(x=>!x||x==='..'||x==='.')||path.includes('\0'))throw new Error('invalid path');const spec=commit+':'+path;if((await git(['cat-file','-t',spec])).toString().trim()!=='blob')throw new Error('not a blob');const bytes=await git(['cat-file','blob',spec]);return {commit,path,encoding:'base64',content:bytes.toString('base64')};}
 throw new Error('unknown operation');
}
