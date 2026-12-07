import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Ifrs18AccountMapping, Ifrs18Category, Ifrs18MappingStatus } from '../../types/ifrs18Presentation';

type AccountOption = { code: string; name: string };
type Props = { companyId: string; token: string; accounts: AccountOption[]; onBack?: () => void };
type StoredMapping = Ifrs18AccountMapping & { id?: string; companyId?: string };

const CATEGORIES: { value: Ifrs18Category; label: string; hint: string }[] = [
  { value: 'OPERATING', label: 'Operación', hint: 'Ingresos y gastos de las actividades principales y otras partidas operativas' },
  { value: 'INVESTING', label: 'Inversión', hint: 'Rendimientos y gastos de activos que generan retornos individualmente y en gran medida independientes' },
  { value: 'FINANCING', label: 'Financiación', hint: 'Ingresos y gastos de pasivos que implican financiación' },
  { value: 'INCOME_TAX', label: 'Impuesto a las ganancias', hint: 'Impuesto a las ganancias del período' },
  { value: 'DISCONTINUED_OPERATIONS', label: 'Operaciones discontinuadas', hint: 'Resultado de operaciones discontinuadas' }
];

const STATUS_LABEL: Record<Ifrs18MappingStatus, string> = {
  PENDING: 'Pendiente',
  REVIEWED: 'Revisado',
  APPROVED: 'Aprobado'
};

export const Ifrs18MappingManager: React.FC<Props> = ({ companyId, token, accounts, onBack }) => {
  const [mappings, setMappings] = useState<StoredMapping[]>([]);
  const [selectedMappingId, setSelectedMappingId] = useState('');
  const [accountCode, setAccountCode] = useState('');
  const [category, setCategory] = useState<Ifrs18Category>('OPERATING');
  const [effectiveFrom, setEffectiveFrom] = useState('2027-01-01');
  const [effectiveTo, setEffectiveTo] = useState('');
  const [rationale, setRationale] = useState('');
  const [status, setStatus] = useState<Ifrs18MappingStatus>('PENDING');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const accountByCode = useMemo(() => new Map(accounts.map(a => [a.code, a.name])), [accounts]);
  const load = useCallback(async () => {
    const bridge = window.sicovenStore as any;
    if (!bridge?.listIfrs18Mappings) {
      setError('La versión actual del puente SQLite no expone la consulta de mapeos NIIF 18.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result = await bridge.listIfrs18Mappings(token, { companyId });
      setMappings(Array.isArray(result?.mappings) ? result.mappings : Array.isArray(result) ? result : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar los mapeos desde SQLite.');
    } finally {
      setLoading(false);
    }
  }, [companyId, token]);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!accountCode || !effectiveFrom || !rationale.trim()) {
      setError('Seleccione una cuenta, indique la fecha de vigencia y documente el fundamento contable.');
      return;
    }
    if (effectiveTo && effectiveTo < effectiveFrom) {
      setError('La fecha final no puede ser anterior a la fecha inicial.');
      return;
    }
    const bridge = window.sicovenStore as any;
    if (!bridge?.saveIfrs18Mapping) {
      setError('La versión actual del puente SQLite no expone el guardado de mapeos NIIF 18.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await bridge.saveIfrs18Mapping(token, {
        ...(selectedMappingId ? { id: selectedMappingId } : {}),
        companyId, accountCode, category, effectiveFrom,
        effectiveTo: effectiveTo || null, rationale: rationale.trim(), status
      });
      setNotice('Mapeo guardado en SQLite. La aprobación requiere revisión y trazabilidad del responsable.');
      setSelectedMappingId('');
      setAccountCode('');
      setEffectiveFrom('2027-01-01');
      setEffectiveTo('');
      setStatus('PENDING');
      setRationale('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar el mapeo.');
    } finally {
      setSaving(false);
    }
  };

  return <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-xl font-black text-slate-900">Mapeo de cuentas · NIIF 18</h2>
        <p className="mt-1 text-sm text-slate-600">Clasificación de presentación por empresa y período. No modifica cuentas ni asientos.</p>
      </div>
      {onBack && <button onClick={onBack} className="rounded-lg border px-3 py-2 text-sm font-semibold">Volver</button>}
    </header>

    <div className="grid gap-3 rounded-xl bg-slate-50 p-4 md:grid-cols-2">
      <label className="text-sm font-semibold text-slate-700 md:col-span-2">Editar mapeo existente (opcional)
        <select value={selectedMappingId} onChange={e => { const id = e.target.value; setSelectedMappingId(id); const m = mappings.find(row => String(row.id || '') === id); if (m) { setAccountCode(m.accountCode); setCategory(m.category); setEffectiveFrom(m.effectiveFrom); setEffectiveTo(m.effectiveTo || ''); setRationale(m.rationale); setStatus(m.status); } else { setAccountCode(''); setCategory('OPERATING'); setEffectiveFrom('2027-01-01'); setEffectiveTo(''); setRationale(''); setStatus('PENDING'); } }} className="mt-1 w-full rounded-lg border bg-white p-2.5">
          <option value="">Crear nuevo mapeo</option>{mappings.map((m, i) => <option key={m.id ?? i} value={String(m.id || '')}>{m.accountCode} · {m.effectiveFrom} · {CATEGORIES.find(c => c.value === m.category)?.label}</option>}
        </select>
      </label>
      <label className="text-sm font-semibold text-slate-700">Cuenta contable
        <select value={accountCode} onChange={e => setAccountCode(e.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2.5">
          <option value="">Seleccione una cuenta…</option>
          {accounts.filter(a => a.code).map(a => <option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}
        </select>
      </label>
      <label className="text-sm font-semibold text-slate-700">Categoría NIIF 18
        <select value={category} onChange={e => setCategory(e.target.value as Ifrs18Category)} className="mt-1 w-full rounded-lg border bg-white p-2.5">
          {CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
        <span className="mt-1 block text-xs font-normal text-slate-500">{CATEGORIES.find(c => c.value === category)?.hint}</span>
      </label>
      <label className="text-sm font-semibold text-slate-700">Vigente desde
        <input type="date" value={effectiveFrom} onChange={e => setEffectiveFrom(e.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2.5" />
      </label>
      <label className="text-sm font-semibold text-slate-700">Vigente hasta (opcional)
        <input type="date" value={effectiveTo} onChange={e => setEffectiveTo(e.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2.5" />
      </label>
      <label className="text-sm font-semibold text-slate-700 md:col-span-2">Fundamento / juicio contable documentado
        <textarea value={rationale} onChange={e => setRationale(e.target.value)} rows={3} className="mt-1 w-full rounded-lg border bg-white p-2.5" placeholder="Explique por qué esta cuenta corresponde a la categoría elegida y registre cualquier juicio relevante." />
      </label>
      <label className="text-sm font-semibold text-slate-700">Estado de revisión
        <select value={status} onChange={e => setStatus(e.target.value as Ifrs18MappingStatus)} className="mt-1 w-full rounded-lg border bg-white p-2.5">
          <option value="PENDING">Pendiente</option>
          <option value="REVIEWED">Revisado</option>
          <option value="APPROVED">Aprobado (requiere evidencia del revisor)</option>
        </select>
      </label>
      <div className="flex items-end"><button disabled={saving} onClick={() => void save()} className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 font-bold text-white disabled:opacity-50">{saving ? 'Guardando…' : 'Guardar mapeo'}</button></div>
    </div>

    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

    <div className="overflow-x-auto">
      <div className="mb-2 flex items-center justify-between"><h3 className="font-bold text-slate-900">Mapeos guardados</h3><button onClick={() => void load()} disabled={loading} className="text-sm font-semibold text-emerald-700">{loading ? 'Actualizando…' : 'Actualizar'}</button></div>
      <table className="w-full min-w-[760px] border-collapse text-left text-xs">
        <thead><tr className="border-b bg-slate-100 text-slate-600"><th className="p-2">Cuenta</th><th className="p-2">Categoría</th><th className="p-2">Vigencia</th><th className="p-2">Estado</th><th className="p-2">Fundamento</th></tr></thead>
        <tbody>
          {mappings.map((m, i) => <tr key={m.id ?? m.accountCode + m.effectiveFrom + i} className="border-b align-top">
            <td className="p-2 font-semibold">{m.accountCode} · {accountByCode.get(m.accountCode) || 'Cuenta'}</td>
            <td className="p-2">{CATEGORIES.find(c => c.value === m.category)?.label || m.category}</td>
            <td className="p-2">{m.effectiveFrom} — {m.effectiveTo || 'Sin fecha final'}</td>
            <td className="p-2"><span className={m.status === 'APPROVED' ? 'rounded bg-emerald-100 px-2 py-1 text-emerald-800' : 'rounded bg-amber-100 px-2 py-1 text-amber-800'}>{STATUS_LABEL[m.status]}</span></td>
            <td className="max-w-sm p-2 whitespace-normal">{m.rationale}</td>
          </tr>)}
          {!loading && mappings.length === 0 && <tr><td colSpan={5} className="p-5 text-center text-slate-500">Aún no hay mapeos. La clasificación debe ser revisada antes de emitir estados NIIF 18.</td></tr>}
        </tbody>
      </table>
    </div>
    <p className="text-xs leading-5 text-slate-500">La categoría no se deduce automáticamente del tipo INGRESOS/COSTOS/GASTOS ni de los campos de flujo de efectivo NIC 7. El contador debe documentar y aprobar los juicios. Este módulo aún no emite el estado financiero NIIF 18.</p>
  </section>;
};
