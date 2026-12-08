/**
 * NIIF 18 presentation domain model.
 *
 * This module is deliberately independent from the existing account taxonomy
 * and journal schema. It consumes signed P&L values already calculated by the
 * accounting engine; it never posts entries or changes source balances.
 * The accountant maintains account classifications directly; no approval workflow is required.
 */

export type Ifrs18Category =
  | 'OPERATING'
  | 'INVESTING'
  | 'FINANCING'
  | 'INCOME_TAX'
  | 'DISCONTINUED_OPERATIONS';

export interface Ifrs18AccountMapping {
  accountCode: string;
  category: Ifrs18Category;
  effectiveFrom: string;
  effectiveTo?: string;
  rationale?: string;
}

export interface Ifrs18PnlLine {
  accountCode: string;
  label: string;
  /** Signed contribution to profit: income positive, expense negative. */
  amount: number;
}

export interface Ifrs18PresentedLine extends Ifrs18PnlLine {
  category: Ifrs18Category;
}

export interface Ifrs18StatementTotals {
  operatingProfit: number;
  profitBeforeFinancingAndIncomeTaxes: number;
  financingNet: number;
  profitBeforeIncomeTaxes: number;
  incomeTax: number;
  profitFromContinuingOperations: number;
  discontinuedOperations: number;
  profitForPeriod: number;
}

export interface Ifrs18PresentationResult {
  lines: Ifrs18PresentedLine[];
  totals: Ifrs18StatementTotals;
  unmappedAccountCodes: string[];
  readyForFinalReport: boolean;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const IFRS18_CATEGORIES: readonly Ifrs18Category[] = [
  'OPERATING', 'INVESTING', 'FINANCING', 'INCOME_TAX', 'DISCONTINUED_OPERATIONS'
];

export function isIfrs18Category(value: unknown): value is Ifrs18Category {
  return IFRS18_CATEGORIES.includes(value as Ifrs18Category);
}

export function isValidIfrs18Date(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Validate a date range without silently normalizing malformed dates. */
export function isValidIfrs18Period(from: string, to: string): boolean {
  return isValidIfrs18Date(from) && isValidIfrs18Date(to) && to >= from;
}

/** Resolve one and only one mapping active on the report date. */
export function resolveIfrs18Mapping(
  mappings: readonly Ifrs18AccountMapping[],
  accountCode: string,
  reportDate: string
): Ifrs18AccountMapping | undefined {
  if (!isValidIfrs18Date(reportDate)) return undefined;
  const normalizedCode = String(accountCode || '').trim();
  const active = mappings.filter(mapping =>
    String(mapping.accountCode || '').trim() === normalizedCode &&
    isIfrs18Category(mapping.category) &&
    isValidIfrs18Date(mapping.effectiveFrom) &&
    (!mapping.effectiveTo ||
      (isValidIfrs18Date(mapping.effectiveTo) && mapping.effectiveTo >= mapping.effectiveFrom)) &&
    mapping.effectiveFrom <= reportDate &&
    (!mapping.effectiveTo || reportDate <= mapping.effectiveTo)
  );
  return active.length === 1 ? active[0] : undefined;
}

/** Build presentation-only NIIF 18 statement; missing/overlapping mappings block finalization. */
export function buildIfrs18Presentation(
  sourceLines: readonly Ifrs18PnlLine[],
  mappings: readonly Ifrs18AccountMapping[],
  reportDate: string
): Ifrs18PresentationResult {
  if (!isValidIfrs18Date(reportDate)) throw new Error('La fecha de presentación NIIF 18 no es válida.');
  const lines: Ifrs18PresentedLine[] = [];
  const unmapped = new Set<string>();
  const seenAccountCodes = new Set<string>();
  for (const source of sourceLines) {
    if (!String(source.accountCode || '').trim() || !String(source.label || '').trim()) {
      throw new Error('Cada línea NIIF 18 requiere código de cuenta y descripción.');
    }
    if (!Number.isFinite(source.amount)) throw new Error('Importe no válido en la cuenta ' + source.accountCode + '.');
    const accountCode = String(source.accountCode).trim();
    if (seenAccountCodes.has(accountCode)) {
      throw new Error('La presentación NIIF 18 contiene código de cuenta duplicado: ' + accountCode + '.');
    }
    seenAccountCodes.add(accountCode);
    const mapping = resolveIfrs18Mapping(mappings, accountCode, reportDate);
    if (!mapping) { unmapped.add(accountCode); continue; }
    lines.push({ ...source, accountCode, label: source.label.trim(), category: mapping.category });
  }
  const sum = (category: Ifrs18Category) => lines.filter(line => line.category === category).reduce((total, line) => total + line.amount, 0);
  const operatingProfit = sum('OPERATING');
  const investingNet = sum('INVESTING');
  const financingNet = sum('FINANCING');
  const incomeTax = sum('INCOME_TAX');
  const discontinuedOperations = sum('DISCONTINUED_OPERATIONS');
  const profitBeforeFinancingAndIncomeTaxes = operatingProfit + investingNet;
  const profitBeforeIncomeTaxes = profitBeforeFinancingAndIncomeTaxes + financingNet;
  const profitFromContinuingOperations = profitBeforeIncomeTaxes + incomeTax;
  const profitForPeriod = profitFromContinuingOperations + discontinuedOperations;
  const calculatedTotals = [
    operatingProfit, investingNet, financingNet, incomeTax, discontinuedOperations,
    profitBeforeFinancingAndIncomeTaxes, profitBeforeIncomeTaxes,
    profitFromContinuingOperations, profitForPeriod
  ];
  if (calculatedTotals.some(value => !Number.isFinite(value))) {
    throw new Error('Los subtotales NIIF 18 exceden el rango numérico permitido.');
  }
  return { lines, totals: { operatingProfit, profitBeforeFinancingAndIncomeTaxes, financingNet, profitBeforeIncomeTaxes, incomeTax, profitFromContinuingOperations, discontinuedOperations, profitForPeriod }, unmappedAccountCodes: [...unmapped].sort(), readyForFinalReport: unmapped.size === 0 };
}
