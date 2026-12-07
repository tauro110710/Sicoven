import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIfrs18Presentation,
  isValidIfrs18Date,
  resolveIfrs18Mapping,
  type Ifrs18AccountMapping,
  type Ifrs18PnlLine
} from './ifrs18Presentation';

const makeMapping = (
  accountCode: string,
  category: Ifrs18AccountMapping['category']
): Ifrs18AccountMapping => ({ accountCode, category, effectiveFrom: '2027-01-01' });

describe('NIIF 18 presentation domain', () => {
  it('validates actual ISO calendar dates', () => {
    assert.equal(isValidIfrs18Date('2027-01-01'), true);
    assert.equal(isValidIfrs18Date('2027-02-29'), false);
    assert.equal(isValidIfrs18Date('2027-13-01'), false);
  });

  it('resolves mapping only within its effective period', () => {
    const currentMapping = makeMapping('4.1', 'OPERATING');
    assert.equal(resolveIfrs18Mapping([currentMapping], '4.1', '2026-12-31'), undefined);
    assert.equal(resolveIfrs18Mapping([currentMapping], '4.1', '2027-01-01'), currentMapping);
  });

  it('calculates required categories and subtotals without changing source lines', () => {
    const source: Ifrs18PnlLine[] = [
      { accountCode: '4.1', label: 'Ingresos operativos', amount: 1000 },
      { accountCode: '5.1', label: 'Gastos operativos', amount: -400 },
      { accountCode: '7.1', label: 'Resultado de inversión', amount: 50 },
      { accountCode: '8.1', label: 'Gasto financiero', amount: -80 },
      { accountCode: '9.1', label: 'Impuesto a las ganancias', amount: -100 },
      { accountCode: '10.1', label: 'Operación discontinuada', amount: 20 }
    ];
    const before = structuredClone(source);
    const mappings = [
      makeMapping('4.1', 'OPERATING'),
      makeMapping('5.1', 'OPERATING'),
      makeMapping('7.1', 'INVESTING'),
      makeMapping('8.1', 'FINANCING'),
      makeMapping('9.1', 'INCOME_TAX'),
      makeMapping('10.1', 'DISCONTINUED_OPERATIONS')
    ];

    const result = buildIfrs18Presentation(source, mappings, '2027-12-31');

    assert.equal(result.totals.operatingProfit, 600);
    assert.equal(result.totals.profitBeforeFinancingAndIncomeTaxes, 650);
    assert.equal(result.totals.profitBeforeIncomeTaxes, 570);
    assert.equal(result.totals.profitFromContinuingOperations, 470);
    assert.equal(result.totals.profitForPeriod, 490);
    assert.equal(result.readyForFinalReport, true);
    assert.deepEqual(source, before);
  });

  it('blocks final presentation only when accounts are unmapped', () => {
    const result = buildIfrs18Presentation(
      [
        { accountCode: '4.1', label: 'Ingreso', amount: 10 },
        { accountCode: '4.2', label: 'Ingreso sin mapeo', amount: 5 }
      ],
      [{
        accountCode: '4.1',
        category: 'OPERATING',
        effectiveFrom: '2027-01-01',
      }],
      '2027-12-31'
    );
    assert.equal(result.readyForFinalReport, false);
    assert.deepEqual(result.unmappedAccountCodes, ['4.2']);
  });

  it('rejects source lines without an account code or label', () => {
    assert.throws(() => buildIfrs18Presentation(
      [{ accountCode: '', label: 'Ingreso', amount: 10 }],
      [{ accountCode: '', category: 'OPERATING', effectiveFrom: '2027-01-01' }],
      '2027-12-31'
    ), /código de cuenta y descripción/);
    assert.throws(() => buildIfrs18Presentation(
      [{ accountCode: '4.1', label: '  ', amount: 10 }],
      [makeMapping('4.1', 'OPERATING')],
      '2027-12-31'
    ), /código de cuenta y descripción/);
  });

  it('rejects invalid report date and non-finite amounts', () => {
    assert.throws(() => buildIfrs18Presentation([], [], '2027-02-30'));
    assert.throws(() => buildIfrs18Presentation(
      [{ accountCode: '4.1', label: 'Bad', amount: Number.NaN }],
      [],
      '2027-12-31'
    ));
  });


  it('selects the mapping effective in 2026 for the comparative and the new mapping in 2027', () => {
    const mappings: Ifrs18AccountMapping[] = [
      { accountCode: '4.1', category: 'OPERATING', effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31' },
      { accountCode: '4.1', category: 'INVESTING', effectiveFrom: '2027-01-01' }
    ];
    assert.equal(resolveIfrs18Mapping(mappings, '4.1', '2026-12-31')?.category, 'OPERATING');
    assert.equal(resolveIfrs18Mapping(mappings, '4.1', '2027-01-01')?.category, 'INVESTING');
  });

  it('does not guess when effective periods overlap', () => {
    const mappings: Ifrs18AccountMapping[] = [
      { accountCode: '4.1', category: 'OPERATING', effectiveFrom: '2026-01-01' },
      { accountCode: '4.1', category: 'INVESTING', effectiveFrom: '2027-01-01' }
    ];
    assert.equal(resolveIfrs18Mapping(mappings, '4.1', '2027-06-30'), undefined);
  });
  it('normalizes whitespace around source and mapping account codes', () => {
    const result = buildIfrs18Presentation(
      [{ accountCode: ' 4.1 ', label: '  Ingreso  ', amount: 12 }],
      [{ accountCode: '4.1 ', category: 'OPERATING', effectiveFrom: '2027-01-01' }],
      '2027-12-31'
    );
    assert.equal(result.readyForFinalReport, true);
    assert.equal(result.lines[0].accountCode, '4.1');
    assert.equal(result.lines[0].label, 'Ingreso');
    assert.deepEqual(result.unmappedAccountCodes, []);
  });

  it('does not accept an unknown persisted category as a valid mapping', () => {
    const result = buildIfrs18Presentation(
      [{ accountCode: '4.1', label: 'Ingreso', amount: 10 }],
      [{ accountCode: '4.1', category: 'OTHER' as Ifrs18AccountMapping['category'], effectiveFrom: '2027-01-01' }],
      '2027-12-31'
    );
    assert.equal(result.readyForFinalReport, false);
    assert.deepEqual(result.unmappedAccountCodes, ['4.1']);
    assert.equal(result.totals.profitForPeriod, 0);
  });


});
