import React, { useEffect, useMemo, useState } from 'react';
import { buildIfrs18Presentation, type Ifrs18AccountMapping, type Ifrs18PnlLine } from '../../types/ifrs18Presentation';
import { buildIfrs18ComparativeReconciliation, type LegacyComparativeLine } from '../../types/ifrs18ComparativeReconciliation';
import type { Company } from '../../types/accounting';
import { exportIfrs18StatementPdf } from '../../utils/pdfGenerator';
import { Ifrs18BusinessActivityProfile } from './Ifrs18BusinessActivityProfile';

type Props = {
  company: Company;
  companyId: string;
  token: string;
  reportDate: string;
  sourceLines: Ifrs18PnlLine[];
  currency: 'BS' | 'USD' | 'DUAL';
  comparativeLines?: Ifrs18PnlLine[];
  comparativeLegacyLines?: LegacyComparativeLine[];
};

const CATEGORY_LABEL: Record<string, string> = {
  OPERATING: 'Categoría operativa',
  INVESTING: 'Categoría de inversión',
  FINANCING: 'Categoría de financiación',
  INCOME_TAX: 'Impuesto a las ganancias',
  DISCONTINUED_OPERATIONS: 'Operaciones discontinuadas'
};

export const Ifrs18StatementView: React.FC<Props> = ({ company, companyId, token, reportDate, sourceLines, currency, comparativeLines, comparativeLegacyLines }) => {
  const [mappings, setMappings] = useState<Ifrs18AccountMapping[]>([]);
  const [mpmRows, setMpmRows] = useState<Array<{reportingPeriodStart:string;reportingPeriodEnd:string;measureName:string;definition:string;calculationMethod:string;amount:number;reconciliation:{label:string;amount:number}[];taxEffect:number|null;nonControllingInterestsEffect:number|null;managementReason:string}>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const bridge = window.sicovenStore as any;
        if (!bridge?.listIfrs18Mappings) throw new Error('El puente SQLite no expone la consulta de mapeos NIIF 18.');
        const rows = await bridge.listIfrs18Mappings(token, { companyId });
        if (alive) setMappings(Array.isArray(rows) ? rows : []);
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'No se pudieron consultar los mapeos.');
      } finally {
        if (alive) setLoading(false);
      }
    };
    void load();
    return () => { alive = false; };
  }, [companyId, token, refresh]);

  useEffect(() => { let alive = true; const loadMpm = async () => { try { const bridge = window.sicovenStore as any; if (!bridge?.listIfrs18Mpm) return; const rows = await bridge.listIfrs18Mpm(token); if (alive && Array.isArray(rows)) setMpmRows(rows); } catch { /* La captura MPM permanece disponible en su pantalla dedicada. */ } }; void loadMpm(); return () => { alive = false; }; }, [companyId, token]);

  const result = useMemo(() => buildIfrs18Presentation(sourceLines, mappings, reportDate), [sourceLines, mappings, reportDate]);
  const amount = (value: number) => value.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (currency === 'USD' ? ' USD' : ' Bs.');
  const comparativeResult = useMemo(() => comparativeLines && comparativeLegacyLines ? buildIfrs18ComparativeReconciliation(comparativeLegacyLines, buildIfrs18Presentation(comparativeLines, mappings, '2026-12-31')) : undefined, [comparativeLines, comparativeLegacyLines, mappings]);
  const categoryRows = (['OPERATING','INVESTING','FINANCING','INCOME_TAX','DISCONTINUED_OPERATIONS'] as const).map(category => ({ category, lines: result.lines.filter(line => line.category === category), total: result.lines.filter(line => line.category === category).reduce((sum, line) => sum + line.amount, 0) }));
  const totalRows = [
    ['Resultado operativo', result.totals.operatingProfit],
    ['Resultado antes de financiación e impuesto a las ganancias', result.totals.profitBeforeFinancingAndIncomeTaxes],
    ['Resultado antes de impuesto a las ganancias', result.totals.profitBeforeIncomeTaxes],
    ['Impuesto a las ganancias', result.totals.incomeTax],
    ['Resultado de operaciones continuadas', result.totals.profitFromContinuingOperations],
    ['Operaciones discontinuadas', result.totals.discontinuedOperations],
    ['Resultado del período', result.totals.profitForPeriod]
  ] as const;

  return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-xl font-black text-slate-900">Estado de resultados · Presentación NIIF 18</h2>
      <p className="mt-1 text-sm text-slate-600">Presentación de saldos calculados del libro, sin generar ni modificar asientos. Fecha: {reportDate}.</p></div>
      <div className="flex gap-2"><button onClick={() => setRefresh(n => n + 1)} disabled={loading} className="rounded-lg border px-3 py-2 text-sm font-semibold">{loading ? 'Consultando…' : 'Actualizar mapeos'}</button><button onClick={async () => { try { setExporting(true); await exportIfrs18StatementPdf(company, reportDate, currency === 'USD' ? 'USD' : 'BS', result.lines, totalRows.map(([label,value]) => ({label,value})), result.unmappedAccountCodes, comparativeResult, mpmRows.filter(row => row.reportingPeriodStart <= reportDate && row.reportingPeriodEnd >= reportDate)); } catch (e) { window.alert('No se pudo exportar el Estado NIIF 18: ' + (e instanceof Error ? e.message : String(e))); } finally { setExporting(false); } }} disabled={exporting || loading || currency === 'DUAL' || !result.readyForFinalReport || Boolean(comparativeResult?.blocked)} title={currency === 'DUAL' ? 'La exportación NIIF 18 aún requiere seleccionar Bs. o USD.' : !result.readyForFinalReport ? 'Complete los mapeos vigentes antes de emitir el PDF final.' : comparativeResult?.blocked ? 'Complete la conciliación comparativa antes de emitir el PDF final.' : undefined} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white">{exporting ? 'Generando PDF…' : 'Exportar PDF'}</button></div>
    </header>
    {Number(reportDate.slice(0,4)) < 2027 && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">NIIF 18 se presenta como formato de transición/ensayo para este ejercicio; la aplicación prevista comienza en 2027. El informe VEN-NIF histórico permanece separado.</p>}
    {currency === 'DUAL' && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">La fuente NIIF 18 entrega un importe por línea y esta vista todavía no genera columnas simultáneas Bs/USD. Seleccione Bs. o USD para exportar un PDF de una sola moneda; el PDF dual queda bloqueado para evitar una presentación engañosa.</p>}
    <Ifrs18BusinessActivityProfile companyId={companyId} token={token} reportDate={reportDate} />
    <div role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm leading-6 text-amber-950">
      <strong>Revisión de actividad principal:</strong> confirme la naturaleza de la entidad y si su actividad principal es invertir en activos o proporcionar financiación a clientes. Esto puede modificar la clasificación de partidas de inversión o financiación; el mapeo contable no certifica por sí solo ese juicio normativo.
    </div>
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {loading && <p className="text-sm text-slate-500">Cargando clasificación desde SQLite…</p>}
    {!loading && !error && !result.readyForFinalReport && <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <strong>Faltan clasificaciones para completar el informe.</strong> Asigne una categoría a cada cuenta de resultado.
      {result.unmappedAccountCodes.length > 0 && <p className="mt-2">Sin mapeo vigente: {result.unmappedAccountCodes.join(', ')}</p>}
    </div>}
    <div className="overflow-x-auto"><table className="w-full min-w-[620px] border-collapse text-sm">
      <thead><tr className="border-b bg-slate-100 text-left"><th className="p-2">Cuenta / rubro</th><th className="p-2">Categoría NIIF 18</th><th className="p-2 text-right">Importe</th></tr></thead>
      <tbody>{categoryRows.map(group => <React.Fragment key={group.category}>{group.lines.map(line => <tr key={line.accountCode} className="border-b"><td className="p-2"><span className="mr-2 font-mono text-slate-500">{line.accountCode}</span>{line.label}</td><td className="p-2">{CATEGORY_LABEL[line.category]}</td><td className="p-2 text-right font-mono">{amount(line.amount)}</td></tr>)}{group.lines.length > 0 && <tr className="border-b bg-slate-50 font-semibold"><td colSpan={2} className="p-2">Subtotal · {CATEGORY_LABEL[group.category]}</td><td className="p-2 text-right font-mono">{amount(group.total)}</td></tr>}</React.Fragment>)}
      {!result.lines.length && <tr><td colSpan={3} className="p-4 text-center text-slate-500">No hay líneas con mapeo activo para la fecha seleccionada.</td></tr>}</tbody>
      <tfoot>{totalRows.map(([label, value]) => <tr key={label} className="border-t-2 border-slate-300 font-bold"><td colSpan={2} className="p-2">{label}</td><td className="p-2 text-right font-mono">{amount(value)}</td></tr>)}</tfoot>
    </table></div>
    {comparativeResult && <section className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4"><h3 className="font-bold text-slate-900">Comparativo 2026 · Reclasificación de transición</h3><p className="text-sm text-slate-600">Conciliación de presentación contra el resultado histórico; asientos y reporte original se mantienen intactos.</p>{comparativeResult.blocked && <p role="alert" className="text-sm text-amber-900">Comparativo bloqueado: {comparativeResult.blockers.join(' · ')}</p>}<div className="overflow-x-auto"><table className="w-full min-w-[560px] text-sm"><thead><tr className="border-b"><th className="p-2 text-left">Cuenta</th><th className="p-2 text-left">Categoría NIIF 18</th><th className="p-2 text-right">Histórico 2026</th><th className="p-2 text-right">Presentación NIIF 18</th><th className="p-2 text-right">Diferencia</th></tr></thead><tbody>{comparativeResult.lines.map(line => <tr key={line.code} className="border-b"><td className="p-2">{line.code} · {line.label}</td><td className="p-2">{CATEGORY_LABEL[line.ifrs18Category] || line.ifrs18Category}</td><td className="p-2 text-right">{amount(line.legacyAmount)}</td><td className="p-2 text-right">{amount(line.ifrs18Amount)}</td><td className="p-2 text-right">{amount(line.presentationDifference)}</td></tr>)}</tbody><tfoot><tr className="font-bold"><td className="p-2">Resultado del período</td><td className="p-2">—</td><td className="p-2 text-right">{amount(comparativeResult.legacyProfit)}</td><td className="p-2 text-right">{amount(comparativeResult.ifrs18Profit)}</td><td className="p-2 text-right">{amount(comparativeResult.totalPresentationDifference)}</td></tr></tfoot></table></div></section>}
    <p className="text-xs leading-5 text-slate-500">La clasificación depende de la naturaleza de las actividades de la entidad, incluida la evaluación de actividades principales especificadas de inversión o financiación a clientes. La aplicabilidad del marco contable y las revelaciones restantes deben confirmarse para completar el conjunto de estados.</p>
  </section>;
};
