/**
 * Transition worksheet helper for the 2026 comparative in 2027 NIIF 18 reports.
 *
 * Presentation-only: does not alter original journal entries or legacy report totals.
 * Amounts must be supplied in the same report currency and scale.
 */
import type { Ifrs18PresentationResult } from './ifrs18Presentation';

export interface LegacyComparativeLine {
  code: string;
  label: string;
  legacyAmount: number;
}

export interface Ifrs18ComparativeReconciliationLine {
  code: string;
  label: string;
  legacyAmount: number;
  ifrs18Amount: number;
  ifrs18Category: string;
  presentationDifference: number;
}

export interface Ifrs18ComparativeReconciliation {
  legacyProfit: number;
  ifrs18Profit: number;
  totalPresentationDifference: number;
  lines: Ifrs18ComparativeReconciliationLine[];
  blocked: boolean;
  blockers: string[];
}

function safeIfrs18Arithmetic(value: number, context: string): number {
  if (!Number.isFinite(value)) throw new Error('La conciliación comparativa excede el rango numérico permitido: ' + context + '.');
  return value;
}

function safeIfrs18Sum(values: readonly number[], context: string): number {
  return values.reduce((sum, value) => safeIfrs18Arithmetic(sum + value, context), 0);
}

/**
 * Build a line-by-line reconciliation from the legacy 2026 P&L to the
 * re-presented comparative. Each account is matched by stable account code.
 * The caller must pass the full legacy line set and the domain result for
 * report date 2026-12-31 using mapping periods applicable to that date.
 */
export function buildIfrs18ComparativeReconciliation(
  legacyLines: readonly LegacyComparativeLine[],
  comparative: Ifrs18PresentationResult
): Ifrs18ComparativeReconciliation {
  const legacyByCode = new Map<string, LegacyComparativeLine>();
  for (const line of legacyLines) {
    if (!line.code.trim() || !line.label.trim() || !Number.isFinite(line.legacyAmount)) {
      throw new Error('La conciliación comparativa contiene una cuenta o importe inválido.');
    }
    const code = line.code.trim();
    if (legacyByCode.has(code)) {
      throw new Error('La conciliación comparativa contiene código duplicado: ' + code);
    }
    legacyByCode.set(code, { ...line, code, label: line.label.trim() });
  }

  const ifrsByCode = new Map<string, number>();
  const categoryByCode = new Map<string, string>();
  const labelByCode = new Map<string, string>();
  for (const line of comparative.lines) {
    if (!line.accountCode.trim() || !line.label.trim() || !Number.isFinite(line.amount)) {
      throw new Error('La presentación NIIF 18 contiene una cuenta, descripción o importe inválido.');
    }
    const code = line.accountCode.trim();
    if (ifrsByCode.has(code)) {
      throw new Error('La presentación comparativa contiene código de cuenta duplicado: ' + code);
    }
    ifrsByCode.set(code, line.amount);
    categoryByCode.set(code, line.category);
    labelByCode.set(code, line.label.trim());
  }

  const codes = [...new Set([...legacyByCode.keys(), ...ifrsByCode.keys()])].sort();
  const lines = codes.map(code => {
    const legacy = legacyByCode.get(code);
    const ifrs18Amount = ifrsByCode.get(code) ?? 0;
    const legacyAmount = legacy?.legacyAmount ?? 0;
    return {
      code,
      label: legacy?.label || labelByCode.get(code) || code,
      legacyAmount,
      ifrs18Amount,
      ifrs18Category: categoryByCode.get(code) || 'SIN CLASIFICACIÓN',
      presentationDifference: safeIfrs18Arithmetic(ifrs18Amount - legacyAmount, 'diferencia por cuenta ' + code)
    };
  });
  const legacyProfit = safeIfrs18Sum(lines.map(line => line.legacyAmount), 'resultado histórico');
  const ifrs18Profit = comparative.totals.profitForPeriod;
  const totalPresentationDifference = safeIfrs18Arithmetic(ifrs18Profit - legacyProfit, 'diferencia total');
  const presentedLineProfit = safeIfrs18Sum(comparative.lines.map(line => line.amount), 'suma de líneas presentadas');
  const totalsMismatch = Math.abs(presentedLineProfit - ifrs18Profit) > 0.005;
  const legacyCodes = new Set(legacyByCode.keys());
  const presentedCodes = new Set(ifrsByCode.keys());
  const missingPresentedCodes = [...legacyCodes].filter(code => !presentedCodes.has(code)).sort();
  const unexpectedPresentedCodes = [...presentedCodes].filter(code => !legacyCodes.has(code)).sort();
  const blockers = [
    ...(totalsMismatch ? ['Las líneas de presentación no concilian con el resultado del período.'] : []),
    ...(missingPresentedCodes.length ? ['Cuentas históricas omitidas en la presentación: ' + missingPresentedCodes.join(', ')] : []),
    ...(unexpectedPresentedCodes.length ? ['Cuentas de presentación no incluidas en el estado histórico: ' + unexpectedPresentedCodes.join(', ')] : []),
    ...(comparative.unmappedAccountCodes.length ? ['Cuentas sin mapeo: ' + comparative.unmappedAccountCodes.join(', ')] : []),
    ...(!comparative.readyForFinalReport ? ['La clasificación comparativa está incompleta.'] : [])
  ];

  return {
    legacyProfit,
    ifrs18Profit,
    totalPresentationDifference,
    lines,
    blocked: blockers.length > 0,
    blockers
  };
}
