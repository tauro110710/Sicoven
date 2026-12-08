'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const store=require('./ifrs18-business-activity.cjs');
test('profile requires company, valid activity and date',()=>{assert.throws(()=>store.validateProfile({mainActivity:'WRONG',effectiveFrom:'2027-01-01'}));assert.throws(()=>store.validateProfile({companyId:'c',mainActivity:'NONE',effectiveFrom:'2027-02-30'}));});
test('profile validation accepts documented activity selections',()=>{for(const mainActivity of ['NONE','INVESTING_ASSETS','FINANCING_CUSTOMERS','BOTH'])store.validateProfile({companyId:'c1',mainActivity,effectiveFrom:'2027-01-01',rationale:'Assess based on entity facts'});});
