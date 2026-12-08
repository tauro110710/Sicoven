'use strict';
const profileStore=require('./ifrs18-business-activity.cjs');
function registerIfrs18BusinessActivityIpc({ipcMain,licenseView,getActiveSession,withDatabase}) {
  if(!ipcMain||typeof ipcMain.handle!=='function'||typeof licenseView!=='function'||
    typeof getActiveSession!=='function'||typeof withDatabase!=='function') throw new TypeError('IPC NIIF 18 actividad no válido.');
  const authorize=token=>{if(!licenseView().authorized||!getActiveSession(token))throw new Error('Sesión no válida o licencia no autorizada.');};
  ipcMain.handle('sicoven:ifrs18-activity-list',(_event,token)=>{authorize(token);return withDatabase(token,(db,companyId)=>profileStore.list(db,companyId));});
  ipcMain.handle('sicoven:ifrs18-activity-save',(_event,token,input)=>{authorize(token);return withDatabase(token,(db,companyId)=>{if(!input||String(input.companyId||'')!==String(companyId))throw new Error('El perfil debe pertenecer a la empresa activa.');return profileStore.save(db,input);});});
  ipcMain.handle('sicoven:ifrs18-activity-resolve',(_event,token,reportDate)=>{authorize(token);return withDatabase(token,(db,companyId)=>profileStore.resolve(db,companyId,reportDate));});
}
module.exports={registerIfrs18BusinessActivityIpc};
