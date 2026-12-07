'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  IFRS18_SCHEMA_VERSION,
  initializeIfrs18PresentationSchema,
  validateIfrs18CompanyConfig,
  saveIfrs18CompanyConfig,
  listIfrs18Mappings,
  saveIfrs18Mapping
} = require('./ifrs18-persistence.cjs');

const validConfig = {
  companyId: 'company-test',
  adoptedFramework: 'IFRS_FULL',
  adoptionEffectiveDate: '2027-01-01',
  comparativePolicy: 'RESTATED_2026'
};

test('schema initialization is additive and idempotent', () => {
  const calls = [];
  const db = {
    exec(sql) { calls.push(sql); },
    prepare(sql) {
      calls.push(sql);
      return { run(params) { calls.push(params); } };
    }
  };
  assert.equal(initializeIfrs18PresentationSchema(db), IFRS18_SCHEMA_VERSION);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /CREATE TABLE IF NOT EXISTS ifrs18_account_mappings/);
  assert.match(calls[0], /CREATE TABLE IF NOT EXISTS ifrs18_transition_reconciliations/);
  assert.match(calls[0], /CREATE TABLE IF NOT EXISTS ifrs18_management_performance_measures/);
  initializeIfrs18PresentationSchema(db);
  assert.equal(calls.length, 2);
});

test('rejects missing company, unknown framework, invalid date and comparative policy', () => {
  assert.throws(() => validateIfrs18CompanyConfig({ ...validConfig, companyId: '' }));
  assert.throws(() => validateIfrs18CompanyConfig({ ...validConfig, adoptedFramework: 'VEN_NIF' }));
  assert.throws(() => validateIfrs18CompanyConfig({ ...validConfig, adoptionEffectiveDate: '2027/01/01' }));
  assert.throws(() => validateIfrs18CompanyConfig({ ...validConfig, adoptionEffectiveDate: '2027-02-30' }));
  assert.throws(() => validateIfrs18CompanyConfig({ ...validConfig, comparativePolicy: 'AUTO' }));
});

test('saves configuration through parameterized upsert only', () => {
  const statements = [];
  const db = {
    exec(sql) { statements.push(sql); },
    prepare(sql) {
      statements.push(sql);
      return { run(params) { statements.push(params); } };
    }
  };
  saveIfrs18CompanyConfig(db, validConfig);
  const sql = statements.find(value => typeof value === 'string' && value.includes('ON CONFLICT(company_id)'));
  const params = statements.find(value => value && typeof value === 'object' && value.companyId);
  assert.ok(sql);
  assert.ok(params);
  assert.equal(params.companyId, 'company-test');
  assert.equal(params.schemaVersion, IFRS18_SCHEMA_VERSION);
  assert.doesNotMatch(sql, /company-test/);
});

test('mapping persistence rejects overlapping effective periods and keeps company/account identity fixed', () => {
  const db = {
    exec() {},
    prepare(sql) {
      if (sql.includes('SELECT id FROM ifrs18_account_mappings')) {
        return { all(companyId, accountCode, id, end, start) {
          return companyId === 'co' && accountCode === '100' && start <= '2027-01-01' && end >= '2027-01-01'
            ? [{ id: 'existing' }] : [];
        }};
      }
      if (sql.includes('INSERT INTO ifrs18_account_mappings')) return { run() {} };
      if (sql.includes('SELECT company_id,account_code')) return { get() { return { company_id: 'co', account_code: '100' }; }};
      if (sql.includes('SELECT id, company_id AS companyId')) return { all() { return []; }};
      throw new Error('Unexpected SQL: ' + sql);
    }
  };
  const mapping = { id: 'm1', companyId: 'co', accountCode: '100', category: 'OPERATING',
    effectiveFrom: '2027-01-01', status: 'PENDING', rationale: '' };
  assert.throws(() => saveIfrs18Mapping(db, mapping), /solapa/);
  assert.deepEqual(listIfrs18Mappings(db, 'co'), []);
});

test('reviewed and approved mappings require rationale, reviewer and valid audit date', () => {
  assert.throws(() => saveIfrs18Mapping({ exec() {}, prepare() {} }, {
    id: 'm-date', companyId: 'co', accountCode: '100', category: 'OPERATING',
    effectiveFrom: '2027-02-30', status: 'PENDING', rationale: ''
  }), /vigencia/);
  assert.throws(() => saveIfrs18Mapping({ exec() {}, prepare() {} }, {
    id: 'm-review', companyId: 'co', accountCode: '100', category: 'OPERATING',
    effectiveFrom: '2027-01-01', status: 'REVIEWED', rationale: 'Justificado'
  }), /revisor y fecha/);
  assert.throws(() => saveIfrs18Mapping({ exec() {}, prepare() {} }, {
    id: 'm1', companyId: 'co', accountCode: '100', category: 'OPERATING',
    effectiveFrom: '2027-01-01', status: 'APPROVED', rationale: ''
  }), /fundamento/);
  assert.throws(() => saveIfrs18Mapping({ exec() {}, prepare() {} }, {
    id: 'm2', companyId: 'co', accountCode: '100', category: 'OPERATING',
    effectiveFrom: '2027-01-01', status: 'APPROVED', rationale: 'Justificado',
    reviewedBy: 'Admin', reviewedAt: '2027-02-30'
  }), /Fecha de revisión inválida/);
});
