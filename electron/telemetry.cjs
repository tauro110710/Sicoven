'use strict';
const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto');
const ENDPOINT='https://crm-sicoven.vercel.app/api/analytics/events';
function createTelemetry({app,productCode,fetchImpl=global.fetch}={}) {
 const idFile=path.join(app.getPath('userData'),'telemetry-installation-id');
 function id(){try{const v=fs.readFileSync(idFile,'utf8').trim();if(/^[a-f0-9-]{32,128}$/i.test(v))return v}catch{}const v=crypto.randomUUID();fs.mkdirSync(path.dirname(idFile),{recursive:true});try{fs.writeFileSync(idFile,v,{mode:0o600,flag:'wx'})}catch{}return v}
 function send(type){return fetchImpl(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({product_code:productCode,event_type:type,installation_id:id(),app_version:app.getVersion(),platform:process.platform}),signal:AbortSignal.timeout(5000)}).catch(()=>null)}
 async function initialize(){const installMarker=path.join(app.getPath('userData'),'telemetry-install-event');const firstMarker=path.join(app.getPath('userData'),'telemetry-first-launch');let installPending=false;let first=false;try{fs.accessSync(installMarker)}catch{installPending=true}try{fs.accessSync(firstMarker)}catch{first=true}if(installPending){await send('install');try{fs.writeFileSync(installMarker,new Date().toISOString(),{mode:0o600,flag:'wx'})}catch{}}if(first){try{fs.writeFileSync(firstMarker,new Date().toISOString(),{mode:0o600,flag:'wx'})}catch{}await send('first_launch')}await send('app_launch')}
 return {initialize,send};
}
module.exports={createTelemetry};
