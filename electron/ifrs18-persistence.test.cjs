'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  IFRS18_SCHEMA_VERSION,
  initializeIfrs18PresentationSchema,
  validateIfrs18CompanyConfig,
  saveIfrs18CompanyConfig,
  listIfrs18Mappings,
  saveIfrs18Mapping,
  validateIfrs18Mpm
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
  assert.equal(calls.filter(sql => typeof sql === 'string' && /CREATE TABLE IF NOT EXISTS ifrs18_/.test(sql)).length, 1);
  assert.match(calls[0], /CREATE TABLE IF NOT EXISTS ifrs18_account_mappings/);
  assert.match(calls[0], /CREATE TABLE IF NOT EXISTS ifrs18_transition_reconciliations/);
  assert.match(calls[0], /CREATE TABLE IF NOT EXISTS ifrs18_management_performance_measures/);
  initializeIfrs18PresentationSchema(db);
  assert.equal(calls.filter(sql => typeof sql === 'string' && /CREATE TABLE IF NOT EXISTS ifrs18_/.test(sql)).length, 2);
});

test('upgrades early NIIF 18 framework metadata schema without dropping saved rows', () => {
  const scripts = [];
  const db = {
    exec(sql) { scripts.push(sql); },
    prepare(sql) {
      assert.match(sql, /sqlite_master/);
      return { get() { return { sql: "CREATE TABLE ifrs18_presentation_meta (adopted_framework CHECK (adopted_framework IN ('IFRS_FULL','OTHER')))" }; } };
    }
  };
  assert.equal(initializeIfrs18PresentationSchema(db), 2);
  const migration = scripts.find(sql => sql.includes('CREATE TABLE ifrs18_presentation_meta_v2'));
  assert.ok(migration);
  assert.match(migration, /INSERT INTO ifrs18_presentation_meta_v2/);
  assert.match(migration, /DROP TABLE ifrs18_presentation_meta/);
  assert.match(migration, /ALTER TABLE ifrs18_presentation_meta_v2 RENAME TO ifrs18_presentation_meta/);
});

test('rejects missing company, unknown framework, invalid date and comparative policy', () => {
  assert.throws(() => validateIfrs18CompanyConfig({ ...validConfig, companyId: '' }));
  assert.doesNotThrow(() => validateIfrs18CompanyConfig({ ...validConfig, adoptedFramework: 'VEN_NIF' }));
  assert.throws(() => validateIfrs18CompanyConfig({ ...validConfig, adoptedFramework: 'UNKNOWN_FRAMEWORK' }));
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
      if (sql.includes('sqlite_master')) return { get() { return undefined; } };
      if (sql.includes('SELECT id FROM ifrs18_account_mappings')) {
        return { all(...params) {
          return params[0] === 'co' && params[1] === '100' && params[2] === 'm1' &&
            params[4] === '2027-01-01' &&
            (params[3] === null || params[3] >= '2027-01-01')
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
    effectiveFrom: '2027-01-01', rationale: '' };
  assert.throws(() => saveIfrs18Mapping(db, mapping), /solapa/);
  assert.deepEqual(listIfrs18Mappings(db, 'co'), []);
});

test('mapping classification needs no reviewer, approval or rationale fields', () => {
  assert.doesNotThrow(() => saveIfrs18Mapping({ exec() {}, prepare(sql) {
    if (sql.includes('sqlite_master')) return { get() { return undefined; } };
    if (sql.includes('SELECT id FROM ifrs18_account_mappings')) return { all() { return []; } };
    if (sql.includes('INSERT INTO ifrs18_account_mappings')) return { run() { return { changes: 1 }; } };
    if (sql.includes('SELECT company_id,account_code')) return { get() { return { company_id: 'co', account_code: '100' }; } };
    if (sql.includes('SELECT id, company_id AS companyId')) return { all() { return [{ id: 'm1', companyId: 'co', accountCode: '100', category: 'OPERATING', effectiveFrom: '2027-01-01' }]; } };
    throw new Error('Unexpected SQL: ' + sql);
  } }, {
    id: 'm1', companyId: 'co', accountCode: '100', category: 'OPERATING',
    effectiveFrom: '2027-01-01'
  }));
});


test('MPM persistence rejects empty primary and reconciliation amounts instead of coercing them to zero', () => {
  const valid = { id: 'mpm-1', companyId: 'co', reportingPeriodStart: '2027-01-01',
    reportingPeriodEnd: '2027-12-31', measureName: 'EBITDA ajustado', definition: 'Definición',
    calculationMethod: 'Método', amount: 0, reconciliation: [{ label: 'Resultado operativo', amount: 0 }],
    taxEffect: null, nonControllingInterestsEffect: null, managementReason: 'Uso gerencial' };
  assert.doesNotThrow(() => validateIfrs18Mpm(valid));
  assert.throws(() => validateIfrs18Mpm({ ...valid, amount: '' }), /importe.*numérico/i);
  assert.throws(() => validateIfrs18Mpm({ ...valid, amount: '   ' }), /importe.*numérico/i);
  assert.throws(() => validateIfrs18Mpm({ ...valid, reconciliation: [{ label: 'Ajuste', amount: '' }] }), /conciliación/i);
  assert.throws(() => validateIfrs18Mpm({ ...valid, reconciliation: [{ label: 'Ajuste', amount: '   ' }] }), /conciliación/i);
  assert.throws(() => validateIfrs18Mpm({ ...valid, amount: 12, reconciliation: [{ label: 'Subtotal NIIF', amount: 10 }, { label: 'Ajuste gerencial', amount: 1 }] }), /suma.*conciliación.*coincidir/i);
  assert.doesNotThrow(() => validateIfrs18Mpm({ ...valid, amount: 11, reconciliation: [{ label: 'Subtotal NIIF', amount: 10 }, { label: 'Ajuste gerencial', amount: 1 }] }));
});

test('MPM reconciliation rejects finite line items whose sum overflows', () => {
  const valid = { id: 'mpm-1', companyId: 'co', reportingPeriodStart: '2027-01-01',
    reportingPeriodEnd: '2027-12-31', measureName: 'EBITDA ajustado', definition: 'Definición',
    calculationMethod: 'Método', amount: 1e308, reconciliation: [{ label: 'A', amount: 1e308 }, { label: 'B', amount: 1e308 }],
    taxEffect: null, nonControllingInterestsEffect: null, managementReason: 'Uso gerencial' };
  assert.throws(() => validateIfrs18Mpm(valid), /suma.*excede.*rango numérico/i);
});


test('MPM rejects whitespace-only tax and non-controlling interest effects', () => {
  const valid = { id: 'mpm-1', companyId: 'co', reportingPeriodStart: '2027-01-01',
    reportingPeriodEnd: '2027-12-31', measureName: 'EBITDA ajustado', definition: 'Definición',
    calculationMethod: 'Método', amount: 10, reconciliation: [{ label: 'Importe conciliado', amount: 10 }],
    taxEffect: null, nonControllingInterestsEffect: null, managementReason: 'Uso gerencial' };
  assert.throws(() => validateIfrs18Mpm({ ...valid, taxEffect: '   ' }), /taxEffect.*numérico o nulo/);
  assert.throws(() => validateIfrs18Mpm({ ...valid, nonControllingInterestsEffect: '   ' }), /nonControllingInterestsEffect.*numérico o nulo/);
  assert.doesNotThrow(() => validateIfrs18Mpm({ ...valid, taxEffect: null, nonControllingInterestsEffect: null }));
});
