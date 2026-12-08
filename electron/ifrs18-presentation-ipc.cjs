'use strict';
const crypto = require('node:crypto');
const { listIfrs18Mappings, saveIfrs18Mapping, listIfrs18Mpm, saveIfrs18Mpm } = require('./ifrs18-persistence.cjs');

function registerIfrs18PresentationIpc({ ipcMain, licenseView, getActiveSession, withDatabase }) {
  if (!ipcMain || typeof ipcMain.handle !== 'function' ||
      typeof licenseView !== 'function' || typeof getActiveSession !== 'function' ||
      typeof withDatabase !== 'function') {
    throw new TypeError('No se pudo registrar el IPC seguro de presentación NIIF 18.');
  }
  function actorFor(token) {
    const actor = getActiveSession(token);
    if (!licenseView().authorized || !actor) throw new Error('Sesión no válida o licencia no autorizada.');
    return actor;
  }
  ipcMain.handle('sicoven:ifrs18-mapping-list', (_event, token) => {
    actorFor(token);
    return withDatabase(token, (activeDb, companyId) => listIfrs18Mappings(activeDb, companyId));
  });
  ipcMain.handle('sicoven:ifrs18-mpm-list', (_event, token) => {
    actorFor(token);
    return withDatabase(token, (activeDb, companyId) => listIfrs18Mpm(activeDb, companyId));
  });
  ipcMain.handle('sicoven:ifrs18-mpm-save', (_event, token, input) => {
    actorFor(token);
    return withDatabase(token, (activeDb, companyId) => {
      if (!input || String(input.companyId || '') !== String(companyId)) throw new Error('La medida MPM debe pertenecer a la empresa activa.');
      const measure = { ...input, id: String(input.id || crypto.randomUUID()) };
      return saveIfrs18Mpm(activeDb, measure);
    });
  });
  ipcMain.handle('sicoven:ifrs18-mapping-save', (_event, token, input) => {
    const actor = actorFor(token);
    return withDatabase(token, (activeDb, companyId) => {
      if (!input || String(input.companyId || '') !== String(companyId)) {
        throw new Error('El mapeo debe pertenecer a la empresa activa.');
      }
      const mapping = { ...input, id: String(input.id || crypto.randomUUID()) };
      return saveIfrs18Mapping(activeDb, mapping);
    });
  });
}
module.exports = { registerIfrs18PresentationIpc };
