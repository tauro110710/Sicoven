'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerIfrs18PresentationIpc } = require('./ifrs18-presentation-ipc.cjs');

function harness({ authorized = true, active = true, companyId = 'co-active' } = {}) {
  const handlers = new Map();
  const calls = [];
  const ipcMain = { handle(name, fn) { handlers.set(name, fn); } };
  const db = {
    exec() {},
    prepare(sql) {
      return {
        all(...params) { calls.push({ sql, params }); return []; },
        get(...params) { calls.push({ sql, params }); return undefined; },
        run(params) { calls.push({ sql, params }); return { changes: 1 }; }
      };
    }
  };
  registerIfrs18PresentationIpc({
    ipcMain,
    licenseView: () => ({ authorized }),
    getActiveSession: token => active && token === 'valid-token' ? { sessionId: 'session' } : null,
    withDatabase: (token, callback) => {
      calls.push({ tenant: companyId, token });
      return callback(db, companyId);
    }
  });
  return { handlers, calls };
}

test('mapping and MPM list IPC requires an authorized active session', async () => {
  const h = harness({ authorized: false });
  assert.throws(() => h.handlers.get('sicoven:ifrs18-mapping-list')({}, 'valid-token'), /licencia no autorizada/);
  assert.throws(() => h.handlers.get('sicoven:ifrs18-mpm-list')({}, 'expired-token'), /Sesión no válida/);
  assert.equal(h.calls.filter(call => call.sql).length, 0);
});

test('mapping and MPM list IPC uses the active tenant database and company filter', async () => {
  const h = harness();
  await h.handlers.get('sicoven:ifrs18-mapping-list')({}, 'valid-token');
  await h.handlers.get('sicoven:ifrs18-mpm-list')({}, 'valid-token');
  const reads = h.calls.filter(call => call.sql && (call.sql.includes('FROM ifrs18_account_mappings') || call.sql.includes('FROM ifrs18_management_performance_measures')));
  assert.equal(h.calls.filter(call => call.tenant === 'co-active').length, 2);
  assert.equal(reads.length, 2);
  assert.deepEqual(reads.map(call => call.params), [['co-active'], ['co-active']]);
});

test('mapping and MPM writes reject a foreign company before touching SQLite', async () => {
  const h = harness();
  assert.throws(() => h.handlers.get('sicoven:ifrs18-mapping-save')({}, 'valid-token', {
    id: 'm1', companyId: 'foreign', accountCode: '4.1', category: 'OPERATING', effectiveFrom: '2027-01-01'
  }), /empresa activa/);
  assert.throws(() => h.handlers.get('sicoven:ifrs18-mpm-save')({}, 'valid-token', {
    id: 'mpm1', companyId: 'foreign'
  }), /empresa activa/);
  assert.equal(h.calls.filter(call => call.sql).length, 0);
  assert.equal(h.calls.filter(call => call.tenant === 'co-active').length, 2);
});
