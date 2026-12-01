// Real Chrome for Testing extension integration checks in an isolated, ignored profile.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync, spawn } = require('node:child_process');
const http = require('node:http');
const { randomBytes } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const runtime = path.join(root, '.gateway-runtime', 'extension-verification');
fs.mkdirSync(runtime, { recursive: true });
for (const name of fs.readdirSync(__dirname)) if (/\.(js|json|html|css)$/.test(name) && !name.startsWith('verify-')) fs.copyFileSync(path.join(__dirname, name), path.join(runtime, name));
const manifest = JSON.parse(fs.readFileSync(path.join(runtime, 'manifest.json')));
// Verification-only permission grants. The distributed extension remains opt-in.
manifest.permissions = [...new Set([...manifest.permissions, 'declarativeNetRequestWithHostAccess', 'tabs'])];
manifest.optional_permissions = [];
manifest.host_permissions.push('http://easp-test.example.test/*');
fs.writeFileSync(path.join(runtime, 'manifest.json'), JSON.stringify(manifest));
fs.writeFileSync(path.join(runtime, 'runtime.html'), '<!doctype html><html><head><meta charset="utf-8"><title>EASP Chrome extension verification</title></head><body>Running real extension checks…</body></html>');
async function run() {
const nonce = randomBytes(24).toString('hex');
let resolveReport;
const received = new Promise(resolve => { resolveReport = resolve; });
const server = http.createServer((req, res) => {
  if (req.url !== '/' + nonce || req.method !== 'POST') { res.writeHead(404).end(); return; }
  let body = ''; req.on('data', d => { body += d; if (body.length > 16384) req.destroy(); });
  req.on('end', () => { try { const data=JSON.parse(body); if (data.passed !== undefined) resolveReport(data); else console.log('Chrome check:',data.progress); res.writeHead(200).end('ok'); } catch { res.writeHead(400).end(); } });
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const callback = 'http://127.0.0.1:' + server.address().port + '/' + nonce;
fs.writeFileSync(path.join(runtime, 'runtime.js'), `
(async () => {
 const checks=[], assert=(ok,name)=>{if(!ok)throw Error(name);checks.push(name);fetch(${JSON.stringify(callback)},{method:'POST',body:JSON.stringify({progress:name})}).catch(()=>{})};
 try {
  assert(chrome.runtime.getManifest().manifest_version===3,'Manifest V3 loaded in real Chrome');
  await new Promise(resolve=>setTimeout(resolve,2000));
  await chrome.storage.session.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
  const email='chrome-runtime-'+Date.now()+'@example.test', password='Synthetic_RuntimeOnly123!';
  const registration=await fetch('http://localhost:3080/api/v1/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'ChromeRuntime'+Date.now(),email,password})});
  assert(registration.status===201,'Disposable local account created');
  const login=await fetch('http://localhost:3080/api/v1/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});
  const account=await login.json(); assert(login.ok && !!account.token,'Extension-origin authentication succeeded');
  await chrome.storage.session.set({easpSession:{origin:'http://localhost:3080',token:account.token,email}});
  const blocked=await fetch('http://localhost:3080/api/v1/gateway/browser/chat',{method:'POST',headers:{Authorization:'Bearer '+account.token,'Content-Type':'application/json'},body:JSON.stringify({message:'password=Synthetic_RuntimeOnly123!'})});
  const result=await blocked.json(); assert(blocked.ok && result.data.action==='BLOCK' && !result.data.forwarded,'Credential blocked through extension-origin gateway');
  const target='http://easp-test.example.test:3080/dlp-demo.html';
  const reachable=await fetch(target,{signal:AbortSignal.timeout(5000),cache:'no-store'});
  assert(reachable.status>0,'Synthetic destination reachable before blocking');
  await chrome.declarativeNetRequest.updateDynamicRules({removeRuleIds:[1000],addRules:[{id:1000,priority:1,action:{type:'block'},condition:{requestDomains:['easp-test.example.test']}}]});
  let networkBlocked=false;try{await fetch(target,{signal:AbortSignal.timeout(5000),cache:'no-store'})}catch(error){networkBlocked=error.name==='TypeError'}
  assert(networkBlocked,'Real destination request blocked by Chrome DNR');
  await chrome.declarativeNetRequest.updateDynamicRules({removeRuleIds:[1000]});
  await configureWebsite('demo',true);
  const demo=await chrome.tabs.create({url:'http://localhost:3080/website-dlp-demo.html',active:true});
  const execute=async func=>(await chrome.scripting.executeScript({target:{tabId:demo.id},func}))[0].result;
  let ready=false;for(let i=0;i<50;i++){try{ready=await execute(()=>!!document.getElementById('easp-demo-send'));if(ready)break}catch{}await new Promise(resolve=>setTimeout(resolve,100))}
  assert(ready,'Website demonstration loaded in Chrome');
  await execute(()=>{document.getElementById('easp-demo-prompt').value='Contact customer@example.com';document.getElementById('easp-demo-send').click()});
  const dialog=()=>execute(async()=>{for(let i=0;i<100;i++){const title=document.getElementById('easp-protection-dialog')?.shadowRoot.querySelector('h2')?.textContent;if(title&&!title.startsWith('Inspecting'))return title;await new Promise(resolve=>setTimeout(resolve,100))}return ''});
  assert(await dialog()==='Sensitive data found','Website send intercepted and inspected');
  assert(await execute(()=>document.getElementById('easp-demo-count').textContent)==='Submissions: 0','Original website submission stopped');
  await execute(()=>document.getElementById('easp-protection-dialog').shadowRoot.querySelector('button').click());
  await new Promise(resolve=>setTimeout(resolve,500));
  assert(await execute(()=>document.getElementById('easp-demo-count').textContent==='Submissions: 1'&&!document.getElementById('easp-demo-received').textContent.includes('customer@example.com')),'Confirmed website submission contains redacted text only');
  await execute(()=>{document.getElementById('easp-demo-prompt').value='Contact next@example.com';document.getElementById('easp-demo-send').click()});
  assert(await dialog()==='Sensitive data found','Second website message inspected');
  await execute(()=>{document.getElementById('easp-demo-prompt').value='Changed after inspection';document.getElementById('easp-protection-dialog').shadowRoot.querySelector('button').click()});
  assert(await dialog()==='Content changed or composer unavailable','Edits invalidate previous website approval');
  await execute(()=>{document.getElementById('easp-protection-dialog').shadowRoot.querySelector('button').click();document.getElementById('easp-demo-prompt').value='password=Synthetic_DemoOnly123!';document.getElementById('easp-demo-send').click()});
  assert(await dialog()==='Submission blocked','Website credential submission blocked');
  assert(await execute(()=>document.getElementById('easp-demo-count').textContent)==='Submissions: 1','Blocked website content never submitted');
  await execute(()=>{document.getElementById('easp-protection-dialog').shadowRoot.querySelector('button').click();document.getElementById('easp-demo-prompt').value='internal launch schedule includes confidential milestones for next quarter';document.getElementById('easp-demo-send').click()});
  assert(await dialog()==='Submission blocked','Confidential document excerpt blocked on website');
  await execute(()=>{document.getElementById('easp-protection-dialog').shadowRoot.querySelector('button').click();const field=document.createElement('input');field.type='file';field.id='easp-test-file';document.body.append(field);const transfer=new DataTransfer();transfer.items.add(new File(['synthetic attachment'],'synthetic.txt',{type:'text/plain'}));field.files=transfer.files;field.dispatchEvent(new Event('change',{bubbles:true}))});
  assert(await dialog()==='Attachment stopped'&&await execute(()=>document.getElementById('easp-test-file').files.length===0),'Direct website attachments stopped and cleared');
  await execute(()=>{document.getElementById('easp-protection-dialog').shadowRoot.querySelector('button').click();document.getElementById('easp-demo-prompt').value='Contact cancel@example.com';document.getElementById('easp-demo-send').click();document.getElementById('easp-protection-dialog').shadowRoot.querySelector('button').click()});
  await new Promise(resolve=>setTimeout(resolve,500));
  assert(await execute(()=>!document.getElementById('easp-protection-dialog')),'Cancelled pending inspection does not reopen or submit');
  await chrome.storage.session.remove('easpSession');
  await execute(()=>{document.getElementById('easp-demo-prompt').value='Ordinary message';document.getElementById('easp-demo-send').click()});
  assert(await dialog()==='Submission stopped','Logged-out website inspection fails closed');
  assert(await execute(()=>document.getElementById('easp-demo-count').textContent)==='Submissions: 1','Only confirmed redacted message reached the website');
  await chrome.tabs.remove(demo.id);
  await chrome.storage.session.remove('easpSession');
  await fetch(${JSON.stringify(callback)},{method:'POST',body:JSON.stringify({passed:true,checks,email,version:chrome.runtime.getManifest().version,browser:navigator.userAgent.split(' ').find(value=>value.startsWith('Chrome/'))})});
 } catch(error){await fetch(${JSON.stringify(callback)},{method:'POST',body:JSON.stringify({passed:false,checks,error:error.message})})}
})();`);
fs.appendFileSync(path.join(runtime, 'background.js'), '\nimportScripts("runtime.js");\n');
const chrome = path.join(root, '.gateway-runtime/browser-test/chrome-win64/chrome.exe');
const screenshot = path.join(root, 'docs/previews/chrome-extension-runtime.png');
const args = ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-background-mode', '--disable-features=HttpsUpgrades', '--user-data-dir=' + path.join(root, '.gateway-runtime/chrome-verification-profile-' + nonce.slice(0,8)), '--load-extension=' + runtime, '--host-resolver-rules=MAP easp-test.example.test 127.0.0.1', '--window-size=1200,900'];
const diagnostic=fs.openSync(path.join(runtime,'chrome-diagnostic.log'),'w');
const child = spawn(chrome, [...args, '--enable-logging=stderr', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', 'chrome-extension://cgjaeiagekfjgdlpgcldpjkgeokcijgc/runtime.html'], { stdio: ['ignore','ignore',diagnostic], windowsHide: true });
child.once('exit',code=>console.log('Test browser process exited:',code));
let timer;
try {
 const report = await Promise.race([received, new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Real Chrome extension test timed out')),30000)})]);
 fs.writeFileSync(path.join(runtime, 'last-report.json'),JSON.stringify(report,null,2));
 if (!report.passed) throw Error(report.error);
 console.log(JSON.stringify(report));
 const text=JSON.stringify(report,null,2).replace(/&/g,'&amp;').replace(/</g,'&lt;');
 fs.writeFileSync(path.join(runtime,'runtime.html'),'<html><head><title>EASP Chrome runtime verification</title></head><body style="font:20px/1.6 system-ui;background:#101d29;color:#d8ffee;padding:40px"><h1>Chrome extension checks passed</h1><pre>'+text+'</pre></body></html>');
} finally {
 clearTimeout(timer); child.kill(); await new Promise(resolve=>setTimeout(resolve,500)); server.close();
 const mongoose=require(path.join(root,'backend/node_modules/mongoose'));
 try {
  await mongoose.connect('mongodb://127.0.0.1:27017/easp_gateway_native',{serverSelectionTimeoutMS:2000});
  await require(path.join(root,'backend/src/models/User')).updateMany({email:/^chrome-runtime-\d+@example\.test$/,username:/^ChromeRuntime\d+$/,role:'Employee'},{$set:{isActive:false},$unset:{refreshToken:1}});
 } finally { await mongoose.disconnect(); }
}
fs.copyFileSync(path.join(__dirname,'background.js'),path.join(runtime,'background.js'));
spawnSync(chrome,[...args,'--screenshot='+screenshot,'--dump-dom','--virtual-time-budget=1000','chrome-extension://cgjaeiagekfjgdlpgcldpjkgeokcijgc/runtime.html'],{stdio:'ignore',windowsHide:true,timeout:15000});
}
run().catch(error=>{console.error('Chrome runtime verification failed:',error.message);process.exitCode=1});
