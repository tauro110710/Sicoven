'use strict';

const ACTIVITIES = new Set(['NONE','INVESTING_ASSETS','FINANCING_CUSTOMERS','BOTH']);
function isRealDate(value) {
  const text = String(value || '');
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(text)) return false;
  const [year, month, day] = text.split('-').map(Number);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1];
}
function validateProfile(profile) {
  if (!profile || !String(profile.companyId || '').trim()) throw new TypeError('Empresa requerida para el perfil NIIF 18.');
  if (!ACTIVITIES.has(profile.mainActivity)) throw new TypeError('Seleccione una actividad principal válida.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(profile.effectiveFrom || ''))) throw new TypeError('Fecha de vigencia inválida.');
  if (profile.rationale !== undefined && String(profile.rationale).length > 8000) throw new TypeError('La justificación no puede superar 8.000 caracteres.');
  if (profile.evidenceReference !== undefined && String(profile.evidenceReference).length > 2000) throw new TypeError('La referencia documental no puede superar 2.000 caracteres.');
}
function initialize(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS ifrs18_business_activity_assessments (
    id TEXT PRIMARY KEY, company_id TEXT NOT NULL, main_activity TEXT NOT NULL
      CHECK(main_activity IN ('NONE','INVESTING_ASSETS','FINANCING_CUSTOMERS','BOTH')),
    effective_from TEXT NOT NULL, rationale TEXT NOT NULL DEFAULT '',
    evidence_reference TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT(datetime('now')),
    UNIQUE(company_id,effective_from)
  );
  CREATE INDEX IF NOT EXISTS idx_ifrs18_activity_company_date
    ON ifrs18_business_activity_assessments(company_id,effective_from);`);
}
function list(db, companyId) {
  if (!String(companyId || '').trim()) throw new TypeError('Empresa requerida.');
  initialize(db);
  return db.prepare(`SELECT id,company_id AS companyId,main_activity AS mainActivity,
    effective_from AS effectiveFrom,rationale,evidence_reference AS evidenceReference
    FROM ifrs18_business_activity_assessments WHERE company_id=? ORDER BY effective_from DESC`).all(companyId);
}
function save(db, input) {
  validateProfile(input); initialize(db);
  const profile={...input,id:String(input.id || require('node:crypto').randomUUID()),
    companyId:String(input.companyId).trim(),rationale:String(input.rationale || ''),
    evidenceReference:String(input.evidenceReference || '')};
  db.prepare(`INSERT INTO ifrs18_business_activity_assessments
    (id,company_id,main_activity,effective_from,rationale,evidence_reference)
    VALUES(@id,@companyId,@mainActivity,@effectiveFrom,@rationale,@evidenceReference)
    ON CONFLICT(company_id,effective_from) DO UPDATE SET
      main_activity=excluded.main_activity,rationale=excluded.rationale,
      evidence_reference=excluded.evidence_reference`).run(profile);
  return list(db,profile.companyId);
}
function resolve(db,companyId,reportDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(reportDate || ''))) throw new TypeError('Fecha de informe inválida.');
  initialize(db);
  return db.prepare(`SELECT id,company_id AS companyId,main_activity AS mainActivity,
    effective_from AS effectiveFrom,rationale,evidence_reference AS evidenceReference
    FROM ifrs18_business_activity_assessments WHERE company_id=? AND effective_from<=?
    ORDER BY effective_from DESC LIMIT 1`).get(companyId,reportDate) || null;
}
module.exports={isRealDate,validateProfile,initialize,list,save,resolve};
