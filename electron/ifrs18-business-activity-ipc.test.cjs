'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const {registerIfrs18BusinessActivityIpc}=require('./ifrs18-business-activity-ipc.cjs');
test('activity profile IPC requires session and binds records to active company',()=>{const handlers={};const db={};registerIfrs18BusinessActivityIpc({ipcMain:{handle:(name,fn)=>handlers[name]=fn},licenseView:()=>({authorized:true}),getActiveSession:token=>token==='ok'?{}:null,withDatabase:(token,fn)=>fn(db,'company-A')});assert.throws(()=>handlers['sicoven:ifrs18-activity-list']({},'bad'));assert.throws(()=>handlers['sicoven:ifrs18-activity-save']({},'ok',{companyId:'company-B',mainActivity:'NONE',effectiveFrom:'2027-01-01'}));});
