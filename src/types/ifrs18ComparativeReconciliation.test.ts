import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildIfrs18ComparativeReconciliation } from './ifrs18ComparativeReconciliation';
import type { Ifrs18PresentationResult } from './ifrs18Presentation';

describe('NIIF 18 comparative transition worksheet', () => {
  it('reconciles by account code without rewriting legacy lines', () => {
    const legacy = [
      { code: '4.1', label: 'Ventas', legacyAmount: 100 },
      { code: '5.1', label: 'Gastos', legacyAmount: -40 }
    ];
    const snapshot = structuredClone(legacy);
    const presentation: Ifrs18PresentationResult = {
      lines: [
        { accountCode: '4.1', label: 'Ventas', amount: 100, category: 'OPERATING' },
        { accountCode: '5.1', label: 'Gastos', amount: -40, category: 'OPERATING' }
      ],
      totals: {
        operatingProfit: 60, profitBeforeFinancingAndIncomeTaxes: 60,
        financingNet: 0, profitBeforeIncomeTaxes: 60,
        incomeTax: 0, profitFromContinuingOperations: 60, discontinuedOperations: 0, profitForPeriod: 60
      },
      unmappedAccountCodes: [], readyForFinalReport: true
    };
    const result = buildIfrs18ComparativeReconciliation(legacy, presentation);
    assert.equal(result.legacyProfit, 60);
    assert.equal(result.ifrs18Profit, 60);
    assert.equal(result.totalPresentationDifference, 0);
    assert.equal(result.blocked, false);
    assert.equal(result.lines.find(line => line.code === '4.1')?.ifrs18Category, 'OPERATING');
    assert.deepEqual(legacy, snapshot);
  });

  it('rejects legacy lines without a label and invalid presentation lines', () => {
    const presentation: Ifrs18PresentationResult = {
      lines: [], totals: {
        operatingProfit: 0, profitBeforeFinancingAndIncomeTaxes: 0,
        financingNet: 0, profitBeforeIncomeTaxes: 0,
        incomeTax: 0, profitFromContinuingOperations: 0, discontinuedOperations: 0, profitForPeriod: 0
      }, unmappedAccountCodes: [], readyForFinalReport: true
    };
    assert.throws(() => buildIfrs18ComparativeReconciliation([
      { code: '4.1', label: ' ', legacyAmount: 1 }
    ], presentation));
    assert.throws(() => buildIfrs18ComparativeReconciliation([], {
      ...presentation, lines: [{ accountCode: '4.1', label: 'Ventas', amount: NaN, category: 'OPERATING' }]
    }));
  });

  it('blocks incomplete comparatives when mappings are missing', () => {
    const presentation: Ifrs18PresentationResult = {
      lines: [],
      totals: {
        operatingProfit: 0, profitBeforeFinancingAndIncomeTaxes: 0,
        financingNet: 0, profitBeforeIncomeTaxes: 0,
        incomeTax: 0, profitFromContinuingOperations: 0, discontinuedOperations: 0, profitForPeriod: 0
      },
      unmappedAccountCodes: ['6.2'], readyForFinalReport: false
    };
    const result = buildIfrs18ComparativeReconciliation([], presentation);
    assert.equal(result.blocked, true);
    assert.equal(result.blockers.length, 2);
  });

  it('rejects duplicate account codes in the legacy source', () => {
    const presentation: Ifrs18PresentationResult = {
      lines: [], totals: {
        operatingProfit: 0, profitBeforeFinancingAndIncomeTaxes: 0,
        financingNet: 0, profitBeforeIncomeTaxes: 0,
        incomeTax: 0, profitFromContinuingOperations: 0, discontinuedOperations: 0, profitForPeriod: 0
      }, unmappedAccountCodes: [], readyForFinalReport: true
    };
    assert.throws(() => buildIfrs18ComparativeReconciliation([
      { code: '4.1', label: 'A', legacyAmount: 1 },
      { code: ' 4.1 ', label: 'B', legacyAmount: 2 }
    ], presentation));
  });
});


describe('NIIF 18 comparative integrity checks', () => {
  it('blocks when signed presentation lines do not reconcile to the stated period profit', () => {
    const presentation: Ifrs18PresentationResult = {
      lines: [{ accountCode: '4.1', label: 'Ventas', amount: 100, category: 'OPERATING' }],
      totals: {
        operatingProfit: 100, profitBeforeFinancingAndIncomeTaxes: 100,
        financingNet: 0, profitBeforeIncomeTaxes: 100,
        incomeTax: 0, profitFromContinuingOperations: 100, discontinuedOperations: 0, profitForPeriod: 90
      },
      unmappedAccountCodes: [], readyForFinalReport: true
    };
    const result = buildIfrs18ComparativeReconciliation([{ code: '4.1', label: 'Ventas', legacyAmount: 90 }], presentation);
    assert.equal(result.blocked, true);
    assert.ok(result.blockers.some(message => message.includes('no concilian')));
  });
});


describe('NIIF 18 comparative line-set completeness', () => {
  const zeroTotals = {
    operatingProfit: 0, profitBeforeFinancingAndIncomeTaxes: 0,
    financingNet: 0, profitBeforeIncomeTaxes: 0,
    incomeTax: 0, profitFromContinuingOperations: 0,
    discontinuedOperations: 0, profitForPeriod: 0
  };
  it('blocks when a legacy comparative account is omitted from the mapped presentation even if totals happen to match', () => {
    const presentation: Ifrs18PresentationResult = {
      lines: [{ accountCode: '4.1', label: 'Ventas', amount: 100, category: 'OPERATING' }],
      totals: { ...zeroTotals, operatingProfit: 100, profitBeforeFinancingAndIncomeTaxes: 100, profitBeforeIncomeTaxes: 100, profitFromContinuingOperations: 100, profitForPeriod: 100 },
      unmappedAccountCodes: [], readyForFinalReport: true
    };
    const result = buildIfrs18ComparativeReconciliation([
      { code: '4.1', label: 'Ventas', legacyAmount: 110 },
      { code: '5.1', label: 'Gastos históricos omitidos', legacyAmount: -10 }
    ], presentation);
    assert.equal(result.blocked, true);
    assert.ok(result.blockers.some(message => message.includes('Cuentas históricas omitidas') && message.includes('5.1')));
  });
  it('blocks unexpected presentation account codes not found in the historical comparative', () => {
    const presentation: Ifrs18PresentationResult = {
      lines: [{ accountCode: '4.1', label: 'Ventas', amount: 100, category: 'OPERATING' }, { accountCode: '4.2', label: 'Ajuste extra', amount: -10, category: 'OPERATING' }],
      totals: { ...zeroTotals, operatingProfit: 90, profitBeforeFinancingAndIncomeTaxes: 90, profitBeforeIncomeTaxes: 90, profitFromContinuingOperations: 90, profitForPeriod: 90 },
      unmappedAccountCodes: [], readyForFinalReport: true
    };
    const result = buildIfrs18ComparativeReconciliation([{ code: '4.1', label: 'Ventas', legacyAmount: 90 }], presentation);
    assert.equal(result.blocked, true);
    assert.ok(result.blockers.some(message => message.includes('Cuentas de presentación no incluidas') && message.includes('4.2')));
  });
});


describe('NIIF 18 comparative source uniqueness', () => {
  it('rejects duplicate presented account codes instead of aggregating and hiding a duplicate source line', () => {
    const presentation: Ifrs18PresentationResult = {
      lines: [
        { accountCode: '4.1', label: 'Ventas', amount: 10, category: 'OPERATING' },
        { accountCode: ' 4.1 ', label: 'Ventas duplicadas', amount: 20, category: 'OPERATING' }
      ],
      totals: {
        operatingProfit: 30, profitBeforeFinancingAndIncomeTaxes: 30,
        financingNet: 0, profitBeforeIncomeTaxes: 30,
        incomeTax: 0, profitFromContinuingOperations: 30,
        discontinuedOperations: 0, profitForPeriod: 30
      },
      unmappedAccountCodes: [], readyForFinalReport: true
    };
    assert.throws(() => buildIfrs18ComparativeReconciliation([
      { code: '4.1', label: 'Ventas', legacyAmount: 30 }
    ], presentation), /código de cuenta duplicado/);
  });
});


describe('NIIF 18 comparative arithmetic integrity', () => {
  it('rejects legacy total overflow when individual account amounts are finite', () => {
    const presentation: Ifrs18PresentationResult = {
      lines: [], totals: {
        operatingProfit: 0, profitBeforeFinancingAndIncomeTaxes: 0,
        financingNet: 0, profitBeforeIncomeTaxes: 0,
        incomeTax: 0, profitFromContinuingOperations: 0,
        discontinuedOperations: 0, profitForPeriod: 0
      }, unmappedAccountCodes: [], readyForFinalReport: true
    };
    assert.throws(() => buildIfrs18ComparativeReconciliation([
      { code: '4.1', label: 'A', legacyAmount: Number.MAX_VALUE },
      { code: '4.2', label: 'B', legacyAmount: Number.MAX_VALUE }
    ], presentation), /excede el rango numérico permitido/);
  });
});
