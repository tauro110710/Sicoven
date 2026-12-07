import React, { useState } from 'react';
import { Ifrs18StatementView } from './Ifrs18StatementView';
import type { LegacyComparativeLine } from '../../types/ifrs18ComparativeReconciliation';
import { useAccounting } from '../../context/AccountingContext';
import {
  Scale,
  Printer,
  CheckCircle2,
  AlertCircle,
  TrendingUp,
  SlidersHorizontal,
  Building,
  FileCheck,
  Plus,
  Download,
  Wallet
} from 'lucide-react';
import { formatBs } from '../../utils/formatters';
import { formatUsdForDate } from '../../utils/monetaryPolicy';
import { isBalanceSheetBalanced, isTrialBalanceBalanced, selectHistoricalReportEntries } from '../../types/accountingReportIntegrity';
import {
  buildIncomeStatementRows,
  buildTrialBalanceRows,
  getReportScaleDate,
  getUnclosedResultAtReportDate,
  roundReportCents,
  roundReportMicroUsd
} from '../../types/reportMonetaryReexpression';
import { NewEntryModal } from '../LibroDiario/NewEntryModal';
import { CompanyLogoHeader } from '../CompanyLogoHeader';
import { HistoricalBalancesView } from './HistoricalBalancesView';
import { AnnualReportsView } from './AnnualReportsView';
import { CashFlowStatementView } from './CashFlowStatementView';
import { ReportErrorBoundary } from './ReportErrorBoundary';
import {
  exportBalanceComprobacionPdf,
  exportBalanceAjustadoPdf,
  exportBalanceGeneralPdf
} from '../../utils/pdfGenerator';

export const BalancesView: React.FC<{ token: string }> = ({ token }) => {
  const { currentCompany, accounts, journalEntries, displayCurrency } = useAccounting();

  const [activeReport, setActiveReport] = useState<'COMPROBACION' | 'AJUSTADO' | 'GENERAL' | 'HISTORICO' | 'ANUAL' | 'FLUJO' | 'IFRS18'>('COMPROBACION');
  const [isAdjustmentModalOpen, setIsAdjustmentModalOpen] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const handleExportPdf = async () => {
    try {
      setIsExportingPdf(true);
      if (activeReport === 'COMPROBACION') {
        await exportBalanceComprobacionPdf(currentCompany, accountBalances);
      } else if (activeReport === 'AJUSTADO') {
        await exportBalanceAjustadoPdf(currentCompany, accountBalances);
      } else if (activeReport === 'GENERAL') {
        await exportBalanceGeneralPdf(
          currentCompany,
          activoAccounts,
          pasivoAccounts,
          patrimonioAccounts,
          ingresosAccounts,
          costosAccounts,
          gastosAccounts,
          {
            totalActivoBs,
            totalActivoUsd,
            totalPasivoBs,
            totalPasivoUsd,
            totalPatrimonioBs,
            totalPatrimonioUsd,
            totalPasivoPatrimonioBs,
            totalPasivoPatrimonioUsd,
            totalIngresosBs,
            totalIngresosUsd,
            totalCostosBs,
            totalCostosUsd,
            totalGastosBs,
            totalGastosUsd,
            utilidadNetaBs,
            utilidadNetaUsd
          }
        );
      }
    } catch (err) {
      console.error('Error generating Balances PDF:', err);
      window.alert('No se pudo generar el PDF de Balances: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setIsExportingPdf(false);
    }
  };

  // The current statement of financial position starts at the latest annual
  // opening entry. That entry already carries forward prior closing balances.
  const companyJournalEntries = selectHistoricalReportEntries(
    journalEntries, currentCompany.id, Number(currentCompany.fiscalYear), 'SITUACION'
  );
  // The income statement always uses operating activity from the selected year,
  // independently from the balance-sheet carry-forward and excluding CIERRE.
  const resultEntries = selectHistoricalReportEntries(
    journalEntries, currentCompany.id, Number(currentCompany.fiscalYear), 'RESULTADOS'
  );
  // Fecha de escala de todos los reportes del ejercicio: cada importe Bs. se
  // reexpresa desde la fecha de su asiento antes de sumarse. La misma fecha de
  // cierre decide si hay equivalente USD: antes de 2018 no se muestra.
  const reportScaleDate = getReportScaleDate(Number(currentCompany.fiscalYear));
  const formatUsdEnEjercicio = (amount: number) => formatUsdForDate(amount, reportScaleDate);

  // Separate non-adjusted entries and adjusted entries within the selected company's
  // balance-sheet period for the trial balance.
  const regularEntries = companyJournalEntries.filter(e => !e.isAdjusted && e.type !== 'AJUSTE');
  const adjustmentEntries = companyJournalEntries.filter(e => e.isAdjusted || e.type === 'AJUSTE');

  // Estado de resultados del ejercicio: cada línea en la escala del reporte.
  const resultAccountBalances = buildIncomeStatementRows(accounts, resultEntries, reportScaleDate)
    .filter(account => account.hasMovement);

  // NIIF 18 comparative transition: prior-year activity is calculated independently
  // at its own report scale/date; legacy rows remain available unchanged elsewhere.
  const comparative2026Entries = selectHistoricalReportEntries(
    journalEntries, currentCompany.id, 2026, 'RESULTADOS'
  );
  const comparative2026Rows = buildIncomeStatementRows(accounts, comparative2026Entries, getReportScaleDate(2026))
    .filter(account => account.hasMovement && ['INGRESOS', 'COSTOS', 'GASTOS'].includes(account.type));
  const comparative2026Lines = comparative2026Rows.map(account => ({
    accountCode: account.code, label: account.name,
    amount: displayCurrency === 'USD' ? (account.type === 'INGRESOS' ? account.adjustedCreditUsd - account.adjustedDebitUsd : account.adjustedDebitUsd - account.adjustedCreditUsd) : (account.type === 'INGRESOS' ? account.adjustedCreditBs - account.adjustedDebitBs : account.adjustedDebitBs - account.adjustedCreditBs)
  }));
  const comparative2026LegacyLines: LegacyComparativeLine[] = comparative2026Lines.map(line => ({
    code: line.accountCode, label: line.label, legacyAmount: line.amount
  }));

  // Hoja de trabajo del Balance de Comprobación y del Balance Ajustado. El
  // acumulador central reexpresa cada asiento antes de sumar y mantiene el USD
  // original en columna independiente.
  const accountBalances = buildTrialBalanceRows(
    accounts, regularEntries, adjustmentEntries, reportScaleDate
  );

  const activeAccounts = accountBalances.filter(a => a.hasMovement);

  // Totals for Balance de Comprobación
  const sumTotalDebitBs = activeAccounts.reduce((s, a) => s + a.totalDebitBs, 0);
  const sumTotalCreditBs = activeAccounts.reduce((s, a) => s + a.totalCreditBs, 0);
  const sumDebitBalancesBs = activeAccounts.reduce((s, a) => s + a.adjustedDebitBs, 0);
  const sumCreditBalancesBs = activeAccounts.reduce((s, a) => s + a.adjustedCreditBs, 0);

  const sumTotalDebitUsd = activeAccounts.reduce((s, a) => s + a.totalDebitUsd, 0);
  const sumTotalCreditUsd = activeAccounts.reduce((s, a) => s + a.totalCreditUsd, 0);
  const sumDebitBalancesUsd = activeAccounts.reduce((s, a) => s + a.adjustedDebitUsd, 0);
  const sumCreditBalancesUsd = activeAccounts.reduce((s, a) => s + a.adjustedCreditUsd, 0);

  // Check equality
  const isComprobacionSquare = isTrialBalanceBalanced({
    totalDebitBs: sumTotalDebitBs,
    totalCreditBs: sumTotalCreditBs,
    debitBalancesBs: sumDebitBalancesBs,
    creditBalancesBs: sumCreditBalancesBs,
    totalDebitUsd: sumTotalDebitUsd,
    totalCreditUsd: sumTotalCreditUsd,
    debitBalancesUsd: sumDebitBalancesUsd,
    creditBalancesUsd: sumCreditBalancesUsd
  });

  // Balance General Calculations (VEN-NIF)
  const activoAccounts = activeAccounts.filter(a => a.type === 'ACTIVO');
  const pasivoAccounts = activeAccounts.filter(a => a.type === 'PASIVO');
  const patrimonioAccounts = activeAccounts.filter(a => a.type === 'PATRIMONIO');
  const ingresosAccounts = resultAccountBalances.filter(a => a.type === 'INGRESOS');
  const costosAccounts = resultAccountBalances.filter(a => a.type === 'COSTOS');
  const gastosAccounts = resultAccountBalances.filter(a => a.type === 'GASTOS');

  // Activos netos (Deudor - Acreedor)
  const totalActivoBs = activoAccounts.reduce(
    (s, a) => s + (a.adjustedDebitBs - a.adjustedCreditBs),
    0
  );
  const totalActivoUsd = activoAccounts.reduce(
    (s, a) => s + (a.adjustedDebitUsd - a.adjustedCreditUsd),
    0
  );

  // Pasivos netos (Acreedor - Deudor)
  const totalPasivoBs = pasivoAccounts.reduce(
    (s, a) => s + (a.adjustedCreditBs - a.adjustedDebitBs),
    0
  );
  const totalPasivoUsd = pasivoAccounts.reduce(
    (s, a) => s + (a.adjustedCreditUsd - a.adjustedDebitUsd),
    0
  );

  // Estado de Resultados: Utilidad o Pérdida Neta
  const totalIngresosBs = ingresosAccounts.reduce(
    (s, a) => s + (a.adjustedCreditBs - a.adjustedDebitBs),
    0
  );
  const totalCostosBs = costosAccounts.reduce(
    (s, a) => s + (a.adjustedDebitBs - a.adjustedCreditBs),
    0
  );
  const totalGastosBs = gastosAccounts.reduce(
    (s, a) => s + (a.adjustedDebitBs - a.adjustedCreditBs),
    0
  );
  // El resultado se cierra al centavo por cuenta, igual que el asiento de cierre.
  const utilidadNetaBs = roundReportCents(totalIngresosBs - totalCostosBs - totalGastosBs);

  const totalIngresosUsd = ingresosAccounts.reduce(
    (s, a) => s + (a.adjustedCreditUsd - a.adjustedDebitUsd),
    0
  );
  const totalCostosUsd = costosAccounts.reduce(
    (s, a) => s + (a.adjustedDebitUsd - a.adjustedCreditUsd),
    0
  );
  const totalGastosUsd = gastosAccounts.reduce(
    (s, a) => s + (a.adjustedDebitUsd - a.adjustedCreditUsd),
    0
  );
  const utilidadNetaUsd = roundReportMicroUsd(totalIngresosUsd - totalCostosUsd - totalGastosUsd);

  // The balance sheet must include only the unclosed result since the latest
  // result-transfer entry. Prior closed results are already inside equity.
  const unclosedResult = getUnclosedResultAtReportDate(companyJournalEntries, accounts, reportScaleDate);

  const patrimonioBaseBs = patrimonioAccounts.reduce(
    (s, a) => s + (a.adjustedCreditBs - a.adjustedDebitBs),
    0
  );
  const totalPatrimonioBs = patrimonioBaseBs + unclosedResult.bs;

  const patrimonioBaseUsd = patrimonioAccounts.reduce(
    (s, a) => s + (a.adjustedCreditUsd - a.adjustedDebitUsd),
    0
  );
  const totalPatrimonioUsd = patrimonioBaseUsd + unclosedResult.usd;

  const totalPasivoPatrimonioBs = totalPasivoBs + totalPatrimonioBs;
  const totalPasivoPatrimonioUsd = totalPasivoUsd + totalPatrimonioUsd;

  const ecuacionCuadrada = isBalanceSheetBalanced({
    totalAssetsBs: totalActivoBs,
    totalLiabilitiesAndEquityBs: totalPasivoPatrimonioBs,
    totalAssetsUsd: totalActivoUsd,
    totalLiabilitiesAndEquityUsd: totalPasivoPatrimonioUsd
  });

  if (activeReport === "HISTORICO") {
    return <HistoricalBalancesView onBack={() => setActiveReport("GENERAL")} />;
  }

  if (activeReport === "ANUAL") {
    return <ReportErrorBoundary title="Reportes Anuales" onBack={() => setActiveReport("GENERAL")}><AnnualReportsView onBack={() => setActiveReport("GENERAL")} /></ReportErrorBoundary>;
  }

  if (activeReport === "IFRS18") {
    const sourceLines = resultAccountBalances.filter(a => ['INGRESOS', 'COSTOS', 'GASTOS'].includes(a.type)).map(a => ({
      accountCode: a.code, label: a.name,
      amount: displayCurrency === 'USD' ? (a.type === 'INGRESOS' ? a.adjustedCreditUsd - a.adjustedDebitUsd : a.adjustedDebitUsd - a.adjustedCreditUsd) : (a.type === 'INGRESOS' ? a.adjustedCreditBs - a.adjustedDebitBs : a.adjustedDebitBs - a.adjustedCreditBs)
    }));
    return <ReportErrorBoundary title="Estado de resultados NIIF 18" onBack={() => setActiveReport("GENERAL")}><Ifrs18StatementView company={currentCompany} companyId={currentCompany.id} token={token} reportDate={reportScaleDate} sourceLines={sourceLines} comparativeLines={comparative2026Lines} comparativeLegacyLines={comparative2026LegacyLines} currency={displayCurrency === 'USD' ? 'USD' : 'BS'} /></ReportErrorBoundary>;
  }

  if (activeReport === "FLUJO") {
    return <ReportErrorBoundary title="Flujo de Efectivo" onBack={() => setActiveReport("GENERAL")}><CashFlowStatementView onBack={() => setActiveReport("GENERAL")} /></ReportErrorBoundary>;
  }

  return (
    <div className="space-y-6">
      {/* Official Header with Selected Company Logo */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 print:border-none print:shadow-none print:p-0">
        <CompanyLogoHeader
          company={currentCompany}
          reportTitle={
            activeReport === 'COMPROBACION'
              ? 'Balance de Comprobación de Sumas y Saldos'
              : activeReport === 'AJUSTADO'
              ? 'Balance de Comprobación Ajustado (Hoja de Trabajo)'
              : 'Estado de Situación Financiera y Estado de Resultados'
          }
          subtitle={
            activeReport === 'COMPROBACION'
              ? 'Confrontación de Totales y Saldos según Principios VEN-NIF (FCCPV)'
              : activeReport === 'AJUSTADO'
              ? 'Hoja de Trabajo de 6 Columnas con Asientos de Ajuste y Saldos Finales'
              : 'Clasificado según Normas Internacionales de Contabilidad VEN-NIF NIC 1'
          }
          periodText={`Ejercicio Fiscal ${currentCompany.fiscalYear} · Escala Bs. al ${reportScaleDate}`}
        />

        {/* Action buttons (hidden on print) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 no-print border-t border-slate-100">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span>Cuentas con movimiento: <strong className="text-slate-900">{activeAccounts.length}</strong></span>
            <span>•</span>
            <span className={isComprobacionSquare ? 'text-emerald-700 font-medium' : 'text-rose-600 font-medium'}>
              {isComprobacionSquare ? 'Partida Doble Cuadrada' : 'Descuadre detectado'}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={handleExportPdf}
              disabled={isExportingPdf}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer border border-slate-300 shadow-sm"
              title="Descargar archivo PDF oficial con logo y márgenes normalizados"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              {isExportingPdf ? 'Generando PDF...' : 'Descargar PDF Oficial'}
            </button>
            <button
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer border border-slate-300"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir Reporte
            </button>
            {activeReport === 'AJUSTADO' && (
              <button
                onClick={() => setIsAdjustmentModalOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-500 rounded-xl transition shadow cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Crear Asiento de Ajuste
              </button>
            )}
          </div>
        </div>

        {/* Report Tabs Switcher (no-print) */}
        <div className="flex items-center gap-2 pt-4 border-slate-200 no-print overflow-x-auto">
          <button
            onClick={() => setActiveReport('COMPROBACION')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
              activeReport === 'COMPROBACION'
                ? 'bg-slate-900 text-white shadow-md'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Scale className="w-4 h-4 text-emerald-400" />
            1. Balance de Comprobación
          </button>

          <button
            onClick={() => setActiveReport('AJUSTADO')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
              activeReport === 'AJUSTADO'
                ? 'bg-slate-900 text-white shadow-md'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4 text-amber-400" />
            2. Balance de Comprobación Ajustado
          </button>

          <button
            onClick={() => setActiveReport('HISTORICO')}
            className="px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer bg-slate-100 text-slate-600 hover:bg-slate-200"
          >
            <TrendingUp className="w-4 h-4 text-emerald-500" />
            4. Balances históricos
          </button>

          <button
            onClick={() => setActiveReport('FLUJO')}
            className="px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer bg-slate-100 text-slate-600 hover:bg-slate-200"
          >
            <Wallet className="w-4 h-4 text-emerald-500" />
            Estado de Flujos de Efectivo
          </button>

          <button
            onClick={() => setActiveReport('ANUAL')}
            className="px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer bg-slate-100 text-slate-600 hover:bg-slate-200"
          >
            <FileCheck className="w-4 h-4 text-emerald-500" />
            5. Reportes Anuales
          </button>

          <button
            onClick={() => setActiveReport('IFRS18')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer ${activeReport === 'IFRS18' ? 'bg-slate-900 text-white shadow-md' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
          >
            <FileCheck className="w-4 h-4 text-violet-500" />
            Estado de resultados NIIF 18
          </button>

          <button
            onClick={() => setActiveReport('GENERAL')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
              activeReport === 'GENERAL'
                ? 'bg-slate-900 text-white shadow-md'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Building className="w-4 h-4 text-sky-400" />
            3. Balance General & Estado de Resultados
          </button>
        </div>
      </div>

      {/* 1. BALANCE DE COMPROBACIÓN */}
      {activeReport === 'COMPROBACION' && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                Balance de Comprobación de Sumas y Saldos
              </h2>
              <p className="text-xs text-slate-500">
                Al {new Date().toLocaleDateString('es-VE')} • Tasa BCV: Bs. {currentCompany.bcvRate.toFixed(2)}
              </p>
            </div>
            {isComprobacionSquare ? (
              <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-100 px-3 py-1 rounded-full border border-emerald-300">
                <CheckCircle2 className="w-4 h-4" />
                Sumas y Saldos Cuadrados (Partida Doble)
              </span>
            ) : (
              <span className="flex items-center gap-1.5 text-xs font-bold text-rose-700 bg-rose-100 px-3 py-1 rounded-full border border-rose-300">
                <AlertCircle className="w-4 h-4" />
                Descuadre en Sumas de Comprobación
              </span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100/90 text-slate-700 border-b border-slate-200 font-semibold">
                  <th className="py-2.5 px-3 w-28">Código</th>
                  <th className="py-2.5 px-3">Cuenta Contable (VEN-NIF)</th>
                  <th className="py-2.5 px-3 w-20 text-center">Tipo</th>
                  <th colSpan={displayCurrency === 'DUAL' ? 2 : 1} className="py-2.5 px-3 text-center border-l border-slate-200 bg-slate-200/50">
                    SUMAS DEL MAYOR
                  </th>
                  <th colSpan={displayCurrency === 'DUAL' ? 2 : 1} className="py-2.5 px-3 text-center border-l border-slate-200 bg-emerald-50/50">
                    SALDOS AJUSTADOS
                  </th>
                </tr>
                <tr className="bg-slate-50 text-slate-600 border-b border-slate-200 text-[11px]">
                  <th></th>
                  <th></th>
                  <th></th>
                  <th className="py-1 px-3 text-right border-l border-slate-200 font-medium">Debe</th>
                  <th className="py-1 px-3 text-right font-medium">Haber</th>
                  <th className="py-1 px-3 text-right border-l border-slate-200 font-medium text-emerald-900">Deudor</th>
                  <th className="py-1 px-3 text-right font-medium text-emerald-900">Acreedor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeAccounts.map(acc => (
                  <tr key={acc.code} className="hover:bg-slate-50/80 transition">
                    <td className="py-2 px-3 font-mono font-medium text-slate-700">{acc.code}</td>
                    <td className="py-2 px-3 font-medium text-slate-900">{acc.name}</td>
                    <td className="py-2 px-3 text-center">
                      <span className="text-[10px] px-1.5 py-0.5 rounded font-semibold bg-slate-100 text-slate-600">
                        {acc.type}
                      </span>
                    </td>

                    {/* Sumas */}
                    <td className="py-2 px-3 text-right font-mono border-l border-slate-100 text-slate-800">
                      {displayCurrency !== 'USD' && formatBs(acc.totalDebitBs)}
                      {displayCurrency === 'DUAL' && <div className="text-[10px] text-slate-400">{formatUsdEnEjercicio(acc.totalDebitUsd)}</div>}
                      {displayCurrency === 'USD' && formatUsdEnEjercicio(acc.totalDebitUsd)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-slate-800">
                      {displayCurrency !== 'USD' && formatBs(acc.totalCreditBs)}
                      {displayCurrency === 'DUAL' && <div className="text-[10px] text-slate-400">{formatUsdEnEjercicio(acc.totalCreditUsd)}</div>}
                      {displayCurrency === 'USD' && formatUsdEnEjercicio(acc.totalCreditUsd)}
                    </td>

                    {/* Saldos */}
                    <td className="py-2 px-3 text-right font-mono font-semibold text-slate-900 border-l border-slate-100 bg-slate-50/30">
                      {acc.adjustedDebitBs > 0 ? (
                        <>
                          {displayCurrency !== 'USD' && formatBs(acc.adjustedDebitBs)}
                          {displayCurrency === 'DUAL' && <div className="text-[10px] text-slate-400">{formatUsdEnEjercicio(acc.adjustedDebitUsd)}</div>}
                          {displayCurrency === 'USD' && formatUsdEnEjercicio(acc.adjustedDebitUsd)}
                        </>
                      ) : '-'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-semibold text-slate-900 bg-slate-50/30">
                      {acc.adjustedCreditBs > 0 ? (
                        <>
                          {displayCurrency !== 'USD' && formatBs(acc.adjustedCreditBs)}
                          {displayCurrency === 'DUAL' && <div className="text-[10px] text-slate-400">{formatUsdEnEjercicio(acc.adjustedCreditUsd)}</div>}
                          {displayCurrency === 'USD' && formatUsdEnEjercicio(acc.adjustedCreditUsd)}
                        </>
                      ) : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-900 text-white font-bold border-t border-slate-800">
                  <td colSpan={3} className="py-3 px-3 text-right text-slate-300">
                    TOTALES Y COMPROBACIÓN:
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-emerald-400 border-l border-slate-800">
                    {displayCurrency !== 'USD' && formatBs(sumTotalDebitBs)}
                    {displayCurrency === 'DUAL' && <div className="text-[10px] text-slate-400">{formatUsdEnEjercicio(sumTotalDebitUsd)}</div>}
                    {displayCurrency === 'USD' && formatUsdEnEjercicio(sumTotalDebitUsd)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-emerald-400">
                    {displayCurrency !== 'USD' && formatBs(sumTotalCreditBs)}
                    {displayCurrency === 'DUAL' && <div className="text-[10px] text-slate-400">{formatUsdEnEjercicio(sumTotalCreditUsd)}</div>}
                    {displayCurrency === 'USD' && formatUsdEnEjercicio(sumTotalCreditUsd)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-sky-400 border-l border-slate-800">
                    {displayCurrency !== 'USD' && formatBs(sumDebitBalancesBs)}
                    {displayCurrency === 'DUAL' && <div className="text-[10px] text-slate-400">{formatUsdEnEjercicio(sumDebitBalancesUsd)}</div>}
                    {displayCurrency === 'USD' && formatUsdEnEjercicio(sumDebitBalancesUsd)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-sky-400">
                    {displayCurrency !== 'USD' && formatBs(sumCreditBalancesBs)}
                    {displayCurrency === 'DUAL' && <div className="text-[10px] text-slate-400">{formatUsdEnEjercicio(sumCreditBalancesUsd)}</div>}
                    {displayCurrency === 'USD' && formatUsdEnEjercicio(sumCreditBalancesUsd)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* 2. BALANCE DE COMPROBACIÓN AJUSTADO */}
      {activeReport === 'AJUSTADO' && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="p-4 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-amber-950 uppercase tracking-wide">
                Hoja de Trabajo y Balance de Comprobación Ajustado (6 Columnas VEN-NIF)
              </h2>
              <p className="text-xs text-amber-800">
                Integra asientos de ajuste (depreciaciones, devengados, provisiones y reexpresión)
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-600 bg-white px-3 py-1 rounded-lg border border-amber-200">
                Asientos de Ajuste: <strong className="text-amber-800">{adjustmentEntries.length}</strong>
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-700 border-b border-slate-200 font-semibold">
                  <th className="py-2.5 px-3 w-28">Código</th>
                  <th className="py-2.5 px-3">Cuenta Contable</th>
                  <th colSpan={2} className="py-2.5 px-3 text-center border-l border-slate-200 bg-slate-200/50">
                    SALDO ANTES DE AJUSTE
                  </th>
                  <th colSpan={2} className="py-2.5 px-3 text-center border-l border-slate-200 bg-amber-100/50 text-amber-900">
                    ASIENTOS DE AJUSTE
                  </th>
                  <th colSpan={2} className="py-2.5 px-3 text-center border-l border-slate-200 bg-emerald-100/50 text-emerald-900">
                    SALDO AJUSTADO
                  </th>
                </tr>
                <tr className="bg-slate-50 text-slate-600 border-b border-slate-200 text-[11px]">
                  <th></th>
                  <th></th>
                  <th className="py-1 px-3 text-right border-l border-slate-200 font-medium">Debe</th>
                  <th className="py-1 px-3 text-right font-medium">Haber</th>
                  <th className="py-1 px-3 text-right border-l border-slate-200 font-medium text-amber-900">Debe</th>
                  <th className="py-1 px-3 text-right font-medium text-amber-900">Haber</th>
                  <th className="py-1 px-3 text-right border-l border-slate-200 font-medium text-emerald-900">Deudor</th>
                  <th className="py-1 px-3 text-right font-medium text-emerald-900">Acreedor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeAccounts.map(acc => (
                  <tr key={acc.code} className="hover:bg-slate-50/80 transition">
                    <td className="py-2 px-3 font-mono font-medium text-slate-700">{acc.code}</td>
                    <td className="py-2 px-3 font-medium text-slate-900">{acc.name}</td>

                    {/* Saldo Previo */}
                    <td className="py-2 px-3 text-right font-mono border-l border-slate-100 text-slate-700">
                      {acc.unadjustedDebitBs > 0 ? formatBs(acc.unadjustedDebitBs) : '-'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-slate-700">
                      {acc.unadjustedCreditBs > 0 ? formatBs(acc.unadjustedCreditBs) : '-'}
                    </td>

                    {/* Ajustes */}
                    <td className="py-2 px-3 text-right font-mono border-l border-slate-100 bg-amber-50/30 text-amber-900">
                      {acc.adjDebitBs > 0 ? formatBs(acc.adjDebitBs) : '-'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono bg-amber-50/30 text-amber-900">
                      {acc.adjCreditBs > 0 ? formatBs(acc.adjCreditBs) : '-'}
                    </td>

                    {/* Saldo Ajustado */}
                    <td className="py-2 px-3 text-right font-mono font-bold border-l border-slate-100 bg-emerald-50/30 text-emerald-950">
                      {acc.adjustedDebitBs > 0 ? formatBs(acc.adjustedDebitBs) : '-'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-bold bg-emerald-50/30 text-emerald-950">
                      {acc.adjustedCreditBs > 0 ? formatBs(acc.adjustedCreditBs) : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-900 text-white font-bold border-t border-slate-800">
                  <td colSpan={2} className="py-3 px-3 text-right text-slate-300">
                    TOTALES:
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-slate-200 border-l border-slate-800">
                    {formatBs(activeAccounts.reduce((s, a) => s + a.unadjustedDebitBs, 0))}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-slate-200">
                    {formatBs(activeAccounts.reduce((s, a) => s + a.unadjustedCreditBs, 0))}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-amber-400 border-l border-slate-800">
                    {formatBs(activeAccounts.reduce((s, a) => s + a.adjDebitBs, 0))}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-amber-400">
                    {formatBs(activeAccounts.reduce((s, a) => s + a.adjCreditBs, 0))}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-emerald-400 border-l border-slate-800">
                    {formatBs(sumDebitBalancesBs)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-emerald-400">
                    {formatBs(sumCreditBalancesBs)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* 3. BALANCE GENERAL & ESTADO DE RESULTADOS */}
      {activeReport === 'GENERAL' && (
        <div className="space-y-6">
          {/* Equation Banner */}
          <div className="bg-gradient-to-r from-slate-900 via-slate-850 to-slate-900 text-white rounded-2xl p-6 shadow-md border border-slate-800">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
              <div>
                <div className="text-xs uppercase tracking-wider text-emerald-400 font-bold">
                  Ecuación Fundamental de la Contabilidad (VEN-NIF)
                </div>
                <div className="text-lg font-bold mt-1">
                  ACTIVO = PASIVO + PATRIMONIO NETO
                </div>
              </div>

              <div className="flex items-center gap-6">
                <div className="text-right">
                  <span className="text-[11px] text-slate-400 block">Total Activo:</span>
                  <span className="text-base font-mono font-bold text-emerald-400">
                    {formatBs(totalActivoBs)}
                  </span>
                  <span className="text-xs font-mono text-slate-400 block">
                    {formatUsdEnEjercicio(totalActivoUsd)}
                  </span>
                </div>
                <div className="text-slate-500 font-bold text-lg">=</div>
                <div className="text-right">
                  <span className="text-[11px] text-slate-400 block">Pasivo + Patrimonio:</span>
                  <span className="text-base font-mono font-bold text-sky-400">
                    {formatBs(totalPasivoPatrimonioBs)}
                  </span>
                  <span className="text-xs font-mono text-slate-400 block">
                    {formatUsdEnEjercicio(totalPasivoPatrimonioUsd)}
                  </span>
                </div>

                {ecuacionCuadrada ? (
                  <span className="p-2 bg-emerald-500/20 text-emerald-400 rounded-xl border border-emerald-500/30" title="Ecuación patrimonial cuadrada en Bs. y USD">
                    <CheckCircle2 className="w-6 h-6" />
                  </span>
                ) : (
                  <span className="p-2 bg-rose-500/20 text-rose-400 rounded-xl border border-rose-500/30" title="Descuadre patrimonial en Bs. o USD">
                    <AlertCircle className="w-6 h-6" />
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* ACTIVO (Lado Izquierdo) */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
              <div className="p-4 bg-emerald-900 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm">1. ACTIVO TOTAL</span>
                </div>
                <div className="text-right">
                  <div className="text-base font-bold font-mono text-emerald-300">
                    {formatBs(totalActivoBs)}
                  </div>
                  <div className="text-xs font-mono text-slate-300">
                    {formatUsdEnEjercicio(totalActivoUsd)}
                  </div>
                </div>
              </div>

              <div className="p-4 divide-y divide-slate-100 text-xs">
                {activoAccounts.map(acc => {
                  const balanceBs = acc.adjustedDebitBs - acc.adjustedCreditBs;
                  const balanceUsd = acc.adjustedDebitUsd - acc.adjustedCreditUsd;
                  return (
                    <div key={acc.code} className="py-2.5 flex items-center justify-between hover:bg-slate-50 px-2 rounded">
                      <div>
                        <span className="font-mono text-slate-500 mr-2">{acc.code}</span>
                        <span className="font-medium text-slate-800">{acc.name}</span>
                      </div>
                      <div className="text-right font-mono">
                        <div className="font-bold text-slate-900">{formatBs(balanceBs)}</div>
                        <div className="text-[10px] text-slate-400">{formatUsdEnEjercicio(balanceUsd)}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* PASIVO Y PATRIMONIO (Lado Derecho) */}
            <div className="space-y-6">
              {/* PASIVOS */}
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
                  <div>
                    <span className="font-bold text-sm">2. PASIVO TOTAL</span>
                  </div>
                  <div className="text-right">
                    <div className="text-base font-bold font-mono text-sky-400">
                      {formatBs(totalPasivoBs)}
                    </div>
                    <div className="text-xs font-mono text-slate-300">
                      {formatUsdEnEjercicio(totalPasivoUsd)}
                    </div>
                  </div>
                </div>

                <div className="p-4 divide-y divide-slate-100 text-xs">
                  {pasivoAccounts.length === 0 ? (
                    <div className="text-slate-400 py-3 text-center">Sin pasivos registrados</div>
                  ) : (
                    pasivoAccounts.map(acc => {
                      const balanceBs = acc.adjustedCreditBs - acc.adjustedDebitBs;
                      const balanceUsd = acc.adjustedCreditUsd - acc.adjustedDebitUsd;
                      return (
                        <div key={acc.code} className="py-2.5 flex items-center justify-between hover:bg-slate-50 px-2 rounded">
                          <div>
                            <span className="font-mono text-slate-500 mr-2">{acc.code}</span>
                            <span className="font-medium text-slate-800">{acc.name}</span>
                          </div>
                          <div className="text-right font-mono">
                            <div className="font-bold text-slate-900">{formatBs(balanceBs)}</div>
                            <div className="text-[10px] text-slate-400">{formatUsdEnEjercicio(balanceUsd)}</div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* PATRIMONIO NETO */}
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="p-4 bg-purple-900 text-white flex items-center justify-between">
                  <div>
                    <span className="font-bold text-sm">3. PATRIMONIO NETO</span>
                  </div>
                  <div className="text-right">
                    <div className="text-base font-bold font-mono text-purple-300">
                      {formatBs(totalPatrimonioBs)}
                    </div>
                    <div className="text-xs font-mono text-slate-300">
                      {formatUsdEnEjercicio(totalPatrimonioUsd)}
                    </div>
                  </div>
                </div>

                <div className="p-4 divide-y divide-slate-100 text-xs">
                  {patrimonioAccounts.map(acc => {
                    const balanceBs = acc.adjustedCreditBs - acc.adjustedDebitBs;
                    const balanceUsd = acc.adjustedCreditUsd - acc.adjustedDebitUsd;
                    return (
                      <div key={acc.code} className="py-2.5 flex items-center justify-between hover:bg-slate-50 px-2 rounded">
                        <div>
                          <span className="font-mono text-slate-500 mr-2">{acc.code}</span>
                          <span className="font-medium text-slate-800">{acc.name}</span>
                        </div>
                        <div className="text-right font-mono">
                          <div className="font-bold text-slate-900">{formatBs(balanceBs)}</div>
                          <div className="text-[10px] text-slate-400">{formatUsdEnEjercicio(balanceUsd)}</div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Resultado del Ejercicio Económico Actual */}
                  <div className="py-3 flex items-center justify-between bg-purple-50/60 px-2 rounded font-semibold text-purple-900">
                    <div>
                      <span className="font-mono text-purple-700 mr-2">3.3.1.02</span>
                      <span>Resultado Neto del Ejercicio (Ganancia / Pérdida)</span>
                    </div>
                    <div className="text-right font-mono">
                      <div className={`font-bold ${utilidadNetaBs >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {formatBs(utilidadNetaBs)}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {formatUsdEnEjercicio(utilidadNetaUsd)}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ESTADO DE RESULTADOS INTEGRADO */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm uppercase tracking-wide">
                  Estado de Resultados (Ganancias y Pérdidas)
                </h3>
                <p className="text-xs text-slate-400">
                  Período: Ejercicio Económico Actual • Moneda: Expresado en Bs. y $ USD
                </p>
              </div>
              <div className="text-right">
                <span className="text-[10px] text-slate-400 block uppercase">Utilidad Neta del Ejercicio:</span>
                <span className={`text-base font-mono font-bold ${utilidadNetaBs >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {formatBs(utilidadNetaBs)}
                </span>
              </div>
            </div>

            <div className="p-6 divide-y divide-slate-100 text-xs">
              {/* Ingresos */}
              <div className="py-3">
                <div className="flex items-center justify-between font-bold text-slate-800 mb-2">
                  <span>(+) Ingresos Operacionales y Ventas:</span>
                  <span className="font-mono text-emerald-700 text-sm">{formatBs(totalIngresosBs)} ({formatUsdEnEjercicio(totalIngresosUsd)})</span>
                </div>
                {ingresosAccounts.map(acc => (
                  <div key={acc.code} className="flex items-center justify-between text-slate-600 pl-4 py-1">
                    <span>{acc.code} - {acc.name}</span>
                    <span className="font-mono">{formatBs(acc.adjustedCreditBs - acc.adjustedDebitBs)}</span>
                  </div>
                ))}
              </div>

              {/* Costos */}
              <div className="py-3">
                <div className="flex items-center justify-between font-bold text-slate-800 mb-2">
                  <span>(-) Costo de Ventas:</span>
                  <span className="font-mono text-rose-700 text-sm">-{formatBs(totalCostosBs)} (-{formatUsdEnEjercicio(totalCostosUsd)})</span>
                </div>
                {costosAccounts.map(acc => (
                  <div key={acc.code} className="flex items-center justify-between text-slate-600 pl-4 py-1">
                    <span>{acc.code} - {acc.name}</span>
                    <span className="font-mono">-{formatBs(acc.adjustedDebitBs - acc.adjustedCreditBs)}</span>
                  </div>
                ))}
              </div>

              {/* Utilidad Bruta */}
              <div className="py-3 flex items-center justify-between font-bold text-slate-900 bg-slate-50 px-3 rounded">
                <span>(=) Utilidad Bruta en Ventas:</span>
                <span className="font-mono text-sm">{formatBs(totalIngresosBs - totalCostosBs)}</span>
              </div>

              {/* Gastos */}
              <div className="py-3">
                <div className="flex items-center justify-between font-bold text-slate-800 mb-2">
                  <span>(-) Gastos Operacionales y Administrativos:</span>
                  <span className="font-mono text-rose-700 text-sm">-{formatBs(totalGastosBs)} (-{formatUsdEnEjercicio(totalGastosUsd)})</span>
                </div>
                {gastosAccounts.map(acc => (
                  <div key={acc.code} className="flex items-center justify-between text-slate-600 pl-4 py-1">
                    <span>{acc.code} - {acc.name}</span>
                    <span className="font-mono">-{formatBs(acc.adjustedDebitBs - acc.adjustedCreditBs)}</span>
                  </div>
                ))}
              </div>

              {/* Utilidad Neta Final */}
              <div className="py-4 flex items-center justify-between font-black text-slate-900 bg-emerald-50/80 px-4 rounded-xl text-sm border border-emerald-200">
                <span className="text-emerald-950 uppercase">Resultado Neto Integral (VEN-NIF NIC 1):</span>
                <div className="text-right font-mono">
                  <div className={`text-base font-bold ${utilidadNetaBs >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {formatBs(utilidadNetaBs)}
                  </div>
                  <div className="text-xs text-slate-600">
                    {formatUsdEnEjercicio(utilidadNetaUsd)}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Official Signatures block (print-only) */}
      <div className="hidden print:grid grid-cols-2 gap-12 pt-12 pb-6 text-xs print-break-inside-avoid">
        <div className="text-center space-y-1">
          <div className="border-t border-black w-60 mx-auto pt-1"></div>
          <p className="font-bold uppercase text-[11px]">CONTADOR PÚBLICO COLEGIADO</p>
          <p className="text-[10px] text-slate-500">C.P.C. N° _________ • Firma y Sello</p>
        </div>
        <div className="text-center space-y-1">
          <div className="border-t border-black w-60 mx-auto pt-1"></div>
          <p className="font-bold uppercase text-[11px]">{currentCompany.name}</p>
          <p className="text-[10px] text-slate-500">REPRESENTANTE LEGAL / ADMINISTRADOR</p>
        </div>
      </div>

      {/* Modal for adding adjustment entries */}
      <NewEntryModal
        isOpen={isAdjustmentModalOpen}
        onClose={() => setIsAdjustmentModalOpen(false)}
      />
    </div>
  );
};
