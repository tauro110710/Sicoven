import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildIfrs18Presentation, isValidIfrs18Date, isValidIfrs18Period, resolveIfrs18Mapping, type Ifrs18AccountMapping, type Ifrs18PnlLine } from './ifrs18Presentation';
const makeMapping = (accountCode: string, category: Ifrs18AccountMapping['category']): Ifrs18AccountMapping => ({ accountCode, category, effectiveFrom: '2027-01-01' });
describe('NIIF 18 presentation domain', () => {
 it('validates actual ISO calendar dates and periods', () => {
  assert.equal(isValidIfrs18Date('2027-01-01'), true); assert.equal(isValidIfrs18Date('2027-02-29'), false); assert.equal(isValidIfrs18Date('2027-13-01'), false);
  assert.equal(isValidIfrs18Period('2027-01-01','2027-12-31'),true); assert.equal(isValidIfrs18Period('2027-02-29','2027-12-31'),false); assert.equal(isValidIfrs18Period('2027-12-31','2027-01-01'),false); assert.equal(isValidIfrs18Period('2027-01-01','2027-02-30'),false);
 });
 it('resolves mapping only within its effective period', () => { const m=makeMapping('4.1','OPERATING'); assert.equal(resolveIfrs18Mapping([m],'4.1','2026-12-31'),undefined); assert.equal(resolveIfrs18Mapping([m],'4.1','2027-01-01'),m); });
 it('calculates categories/subtotals without modifying source', () => {
  const source:Ifrs18PnlLine[]=[{accountCode:'4.1',label:'Ingresos operativos',amount:1000},{accountCode:'5.1',label:'Gastos operativos',amount:-400},{accountCode:'7.1',label:'Resultado de inversión',amount:50},{accountCode:'8.1',label:'Gasto financiero',amount:-80},{accountCode:'9.1',label:'Impuesto a las ganancias',amount:-100},{accountCode:'10.1',label:'Operación discontinuada',amount:20}]; const before=structuredClone(source); const mappings=[makeMapping('4.1','OPERATING'),makeMapping('5.1','OPERATING'),makeMapping('7.1','INVESTING'),makeMapping('8.1','FINANCING'),makeMapping('9.1','INCOME_TAX'),makeMapping('10.1','DISCONTINUED_OPERATIONS')]; const r=buildIfrs18Presentation(source,mappings,'2027-12-31');
  assert.equal(r.totals.operatingProfit,600); assert.equal(r.totals.profitBeforeFinancingAndIncomeTaxes,650); assert.equal(r.totals.profitBeforeIncomeTaxes,570); assert.equal(r.totals.profitFromContinuingOperations,470); assert.equal(r.totals.profitForPeriod,490); assert.equal(r.readyForFinalReport,true); assert.deepEqual(source,before);
 });
 it('blocks final report when any account is unmapped',()=>{const r=buildIfrs18Presentation([{accountCode:'4.1',label:'Ingreso',amount:10},{accountCode:'4.2',label:'Sin mapa',amount:5}],[makeMapping('4.1','OPERATING')],'2027-12-31');assert.equal(r.readyForFinalReport,false);assert.deepEqual(r.unmappedAccountCodes,['4.2']);});
 it('rejects blank account code/label and non-finite amounts',()=>{assert.throws(()=>buildIfrs18Presentation([{accountCode:'',label:'Ingreso',amount:10}],[],'2027-12-31'),/código de cuenta y descripción/);assert.throws(()=>buildIfrs18Presentation([{accountCode:'4.1',label:' ',amount:10}],[],'2027-12-31'),/código de cuenta y descripción/);assert.throws(()=>buildIfrs18Presentation([{accountCode:'4.1',label:'Bad',amount:Number.NaN}],[],'2027-12-31'));});
 it('rejects invalid report date',()=>assert.throws(()=>buildIfrs18Presentation([],[],'2027-02-30')));
 it('selects correct mapping for comparative and current period',()=>{const ms:Ifrs18AccountMapping[]=[{accountCode:'4.1',category:'OPERATING',effectiveFrom:'2026-01-01',effectiveTo:'2026-12-31'},{accountCode:'4.1',category:'INVESTING',effectiveFrom:'2027-01-01'}];assert.equal(resolveIfrs18Mapping(ms,'4.1','2026-12-31')?.category,'OPERATING');assert.equal(resolveIfrs18Mapping(ms,'4.1','2027-01-01')?.category,'INVESTING');});
 it('does not guess on overlapping mappings',()=>{const ms:Ifrs18AccountMapping[]=[{accountCode:'4.1',category:'OPERATING',effectiveFrom:'2026-01-01'},{accountCode:'4.1',category:'INVESTING',effectiveFrom:'2027-01-01'}];assert.equal(resolveIfrs18Mapping(ms,'4.1','2027-06-30'),undefined);});
 it('normalizes source/mapping account codes',()=>{const r=buildIfrs18Presentation([{accountCode:' 4.1 ',label:' Ingreso ',amount:12}],[{accountCode:'4.1 ',category:'OPERATING',effectiveFrom:'2027-01-01'}],'2027-12-31');assert.equal(r.readyForFinalReport,true);assert.equal(r.lines[0].accountCode,'4.1');assert.equal(r.lines[0].label,'Ingreso');assert.deepEqual(r.unmappedAccountCodes,[]);});
 it('rejects unknown persisted category',()=>{const r=buildIfrs18Presentation([{accountCode:'4.1',label:'Ingreso',amount:10}],[{accountCode:'4.1',category:'OTHER' as Ifrs18AccountMapping['category'],effectiveFrom:'2027-01-01'}],'2027-12-31');assert.equal(r.readyForFinalReport,false);assert.deepEqual(r.unmappedAccountCodes,['4.1']);assert.equal(r.totals.profitForPeriod,0);});
});


describe('NIIF 18 statement source integrity', () => {
  it('rejects duplicate source account codes instead of silently double-counting them', () => {
    const mappings = [makeMapping('4.1', 'OPERATING')];
    assert.throws(() => buildIfrs18Presentation([
      { accountCode: '4.1', label: 'Ventas', amount: 10 },
      { accountCode: ' 4.1 ', label: 'Ventas duplicadas', amount: 20 }
    ], mappings, '2027-12-31'), /código de cuenta duplicado/);
  });
});


describe('NIIF 18 arithmetic integrity', () => {
  it('rejects totals that overflow even when every individual source amount is finite', () => {
    const mappings = [makeMapping('4.1', 'OPERATING'), makeMapping('4.2', 'OPERATING')];
    assert.throws(() => buildIfrs18Presentation([
      { accountCode: '4.1', label: 'Ingreso 1', amount: Number.MAX_VALUE },
      { accountCode: '4.2', label: 'Ingreso 2', amount: Number.MAX_VALUE }
    ], mappings, '2027-12-31'), /subtotales NIIF 18 exceden/);
  });
});
