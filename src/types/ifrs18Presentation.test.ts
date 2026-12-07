import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIfrs18Presentation,
  isValidIfrs18Date,
  resolveIfrs18Mapping,
  type Ifrs18AccountMapping,
  type Ifrs18PnlLine
} from './ifrs18Presentation';

const approvedMapping = (
  accountCode: string,
  category: Ifrs18AccountMapping['category']
): Ifrs18AccountMapping => ({
  accountCode,
  category,
  effectiveFrom: '2027-01-01',
  status: 'APPROVED',
  rationale: 'Clasificación documentada y aprobada para el caso de prueba.',
  reviewedBy: 'QA',
  reviewedAt: '2026-12-01'
});

describe('NIIF 18 presentation domain', () => {
  it('validates actual ISO calendar dates', () => {
    assert.equal(isValidIfrs18Date('2027-01-01'), true);
    assert.equal(isValidIfrs18Date('2027-02-29'), false);
    assert.equal(isValidIfrs18Date('2027-13-01'), false);
  });

  it('resolves mapping only within its effective period', () => {
    const mapping = approvedMapping('4.1', 'OPERATING');
    assert.equal(resolveIfrs18Mapping([mapping], '4.1', '2026-12-31'), undefined);
    assert.equal(resolveIfrs18Mapping([mapping], '4.1', '2027-01-01'), mapping);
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
      approvedMapping('4.1', 'OPERATING'),
      approvedMapping('5.1', 'OPERATING'),
      approvedMapping('7.1', 'INVESTING'),
      approvedMapping('8.1', 'FINANCING'),
      approvedMapping('9.1', 'INCOME_TAX'),
      approvedMapping('10.1', 'DISCONTINUED_OPERATIONS')
    ];

    const result = buildIfrs18Presentation(source, mappings, '2027-12-31');

    assert.equal(result.totals.operatingProfit, 600);
    assert.equal(result.totals.profitBeforeFinancingAndIncomeTaxes, 650);
    assert.equal(result.totals.profitBeforeIncomeTaxes, 570);
    assert.equal(result.totals.profitForPeriod, 490);
    assert.equal(result.readyForFinalReport, true);
    assert.deepEqual(source, before);
  });

  it('blocks final presentation when accounts are unmapped or not approved', () => {
    const result = buildIfrs18Presentation(
      [
        { accountCode: '4.1', label: 'Ingreso', amount: 10 },
        { accountCode: '4.2', label: 'Ingreso sin mapeo', amount: 5 }
      ],
      [{
        accountCode: '4.1',
        category: 'OPERATING',
        effectiveFrom: '2027-01-01',
        status: 'PENDING',
        rationale: ''
      }],
      '2027-12-31'
    );
    assert.equal(result.readyForFinalReport, false);
    assert.deepEqual(result.unmappedAccountCodes, ['4.2']);
    assert.deepEqual(result.unapprovedAccountCodes, ['4.1']);
  });

  it('rejects invalid report date and non-finite amounts', () => {
    assert.throws(() => buildIfrs18Presentation([], [], '2027-02-30'));
    assert.throws(() => buildIfrs18Presentation(
      [{ accountCode: '4.1', label: 'Bad', amount: Number.NaN }],
      [],
      '2027-12-31'
    ));
  });
});
