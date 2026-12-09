import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveNiif18Applicability } from './niif18FrameworkApplicability';
test('legacy company without explicit framework remains gated off', () => assert.equal(resolveNiif18Applicability({}, '2027-01-01').status, 'UNCONFIRMED_FRAMEWORK'));
test('VEN-NIF and SME framework do not activate full NIIF 18 presentation', () => {
  for (const framework of ['VEN_NIF_GE', 'VEN_NIF_PYME', 'OTHER'] as const) assert.equal(resolveNiif18Applicability({ framework }, '2027-01-01').enabled, false);
});
test('full IFRS does not activate before effective date without early adoption', () => {
  assert.equal(resolveNiif18Applicability({ framework: 'IFRS_FULL' }, '2026-12-31').status, 'NOT_YET_ADOPTED');
  assert.equal(resolveNiif18Applicability({ framework: 'IFRS_FULL' }, '2027-01-01').status, 'EFFECTIVE');
});
test('early adoption requires explicit date and respects reporting period', () => {
  assert.equal(resolveNiif18Applicability({ framework: 'IFRS_FULL', niif18EarlyAdoption: true }, '2026-01-01').enabled, false);
  assert.equal(resolveNiif18Applicability({ framework: 'IFRS_FULL', niif18EarlyAdoption: true, adoptionDate: '2026-04-01' }, '2026-03-31').enabled, false);
  assert.equal(resolveNiif18Applicability({ framework: 'IFRS_FULL', niif18EarlyAdoption: true, adoptionDate: '2026-04-01' }, '2026-12-31').enabled, true);
});
test('framework is not inferred and invalid report dates are rejected', () => {
  assert.equal(resolveNiif18Applicability({ framework: null }, '2027-01-01').enabled, false);
  assert.throws(() => resolveNiif18Applicability({ framework: 'IFRS_FULL' }, '2027-02-30'));
});
