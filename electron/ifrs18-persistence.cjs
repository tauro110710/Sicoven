'use strict';

/**
 * Additive NIIF 18 SQLite persistence.
 *
 * The caller must pass the active company/tenant SQLite connection obtained
 * through the existing tenant runtime. This module never opens a database,
 * changes journal entries, or migrates prior accounting balances.
 *
 * Schema is intentionally versioned and idempotent: existing SICOVEN files
 * receive only new tables/indexes. Account mapping decisions are date-effective
 * and audit-ready; report-specific MPM disclosures are separate from ledger data.
 */
const IFRS18_SCHEMA_VERSION = 1;

function initializeIfrs18PresentationSchema(db) {
  if (!db || typeof db.exec !== 'function' || typeof db.prepare !== 'function') {
    throw new TypeError('Se requiere una conexión SQLite válida.');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS ifrs18_presentation_meta (
      company_id TEXT PRIMARY KEY,
      schema_version INTEGER NOT NULL,
      adopted_framework TEXT NOT NULL CHECK (adopted_framework IN ('IFRS_FULL','OTHER')),
      adoption_effective_date TEXT NOT NULL,
      comparative_policy TEXT NOT NULL CHECK (comparative_policy IN ('RESTATED_2026','NO_COMPARATIVE')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ifrs18_account_mappings (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      account_code TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN (
        'OPERATING','INVESTING','FINANCING','INCOME_TAX','DISCONTINUED_OPERATIONS'
      )),
      effective_from TEXT NOT NULL,
      effective_to TEXT,
      status TEXT NOT NULL CHECK (status IN ('PENDING','REVIEWED','APPROVED')),
      rationale TEXT NOT NULL DEFAULT '',
      reviewed_by TEXT,
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (length(effective_from) = 10),
      CHECK (effective_to IS NULL OR (length(effective_to) = 10 AND effective_to >= effective_from)),
      CHECK (status <> 'APPROVED' OR (length(trim(rationale)) > 0 AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
    );

    CREATE INDEX IF NOT EXISTS idx_ifrs18_mapping_company_account_dates
      ON ifrs18_account_mappings(company_id, account_code, effective_from, effective_to);

    CREATE TABLE IF NOT EXISTS ifrs18_management_performance_measures (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      reporting_period_start TEXT NOT NULL,
      reporting_period_end TEXT NOT NULL,
      measure_name TEXT NOT NULL,
      definition TEXT NOT NULL,
      calculation_method TEXT NOT NULL,
      amount REAL NOT NULL,
      reconciliation_json TEXT NOT NULL,
      tax_effect REAL,
      non_controlling_interests_effect REAL,
      management_reason TEXT NOT NULL,
      approved_by TEXT,
      approved_at TEXT,
      status TEXT NOT NULL CHECK (status IN ('DRAFT','APPROVED')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (reporting_period_end >= reporting_period_start),
      CHECK (status <> 'APPROVED' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))
    );

    CREATE INDEX IF NOT EXISTS idx_ifrs18_mpm_company_period
      ON ifrs18_management_performance_measures(company_id, reporting_period_start, reporting_period_end);

    CREATE TABLE IF NOT EXISTS ifrs18_transition_reconciliations (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      comparative_period_start TEXT NOT NULL,
      comparative_period_end TEXT NOT NULL,
      legacy_line_code TEXT NOT NULL,
      legacy_line_label TEXT NOT NULL,
      legacy_amount REAL NOT NULL,
      ifrs18_line_code TEXT NOT NULL,
      ifrs18_line_label TEXT NOT NULL,
      reclassification_amount REAL NOT NULL,
      explanation TEXT NOT NULL,
      approved_by TEXT,
      approved_at TEXT,
      status TEXT NOT NULL CHECK (status IN ('DRAFT','APPROVED')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (comparative_period_end >= comparative_period_start),
      CHECK (status <> 'APPROVED' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))
    );

    CREATE INDEX IF NOT EXISTS idx_ifrs18_transition_company_period
      ON ifrs18_transition_reconciliations(company_id, comparative_period_start, comparative_period_end);
  `);

  return IFRS18_SCHEMA_VERSION;
}

const IFRS18_CATEGORIES = new Set(['OPERATING','INVESTING','FINANCING','INCOME_TAX','DISCONTINUED_OPERATIONS']);
const IFRS18_MAPPING_STATUSES = new Set(['PENDING','REVIEWED','APPROVED']);
function isIsoDate(value) {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(String(value || ''))) return false;
  const date = new Date(String(value) + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function validateIfrs18Mapping(mapping) {
  if (!mapping || !String(mapping.id || '').trim() || !String(mapping.companyId || '').trim() ||
      !String(mapping.accountCode || '').trim()) throw new TypeError('El mapeo requiere ID, empresa y cuenta.');
  if (!IFRS18_CATEGORIES.has(mapping.category)) throw new TypeError('Categoría NIIF 18 inválida.');
  if (!isIsoDate(mapping.effectiveFrom) ||
      (mapping.effectiveTo && !isIsoDate(mapping.effectiveTo)) ||
      (mapping.effectiveTo && mapping.effectiveTo < mapping.effectiveFrom)) throw new TypeError('Rango de vigencia inválido.');
  if (!IFRS18_MAPPING_STATUSES.has(mapping.status)) throw new TypeError('Estado de revisión inválido.');
  if (mapping.status === 'REVIEWED' && (!String(mapping.rationale || '').trim() ||
      !String(mapping.reviewedBy || '').trim() || !String(mapping.reviewedAt || '').trim())) {
    throw new TypeError('Un mapeo revisado debe incluir fundamento, revisor y fecha.');
  }
  if (mapping.reviewedAt && !isIsoDate(mapping.reviewedAt)) throw new TypeError('Fecha de revisión inválida.');
  if (mapping.status === 'APPROVED' && (!String(mapping.rationale || '').trim() ||
      !String(mapping.reviewedBy || '').trim() || !String(mapping.reviewedAt || '').trim())) {
    throw new TypeError('Un mapeo aprobado debe incluir fundamento, revisor y fecha.');
  }
}
function listIfrs18Mappings(db, companyId) {
  if (!String(companyId || '').trim()) throw new TypeError('Empresa requerida.');
  initializeIfrs18PresentationSchema(db);
  return db.prepare(`SELECT id, company_id AS companyId, account_code AS accountCode,
    category, effective_from AS effectiveFrom, effective_to AS effectiveTo,
    status, rationale, reviewed_by AS reviewedBy, reviewed_at AS reviewedAt
    FROM ifrs18_account_mappings WHERE company_id=? ORDER BY account_code,effective_from`).all(companyId);
}
function saveIfrs18Mapping(db, mapping) {
  validateIfrs18Mapping(mapping);
  initializeIfrs18PresentationSchema(db);
  const overlaps = db.prepare(`SELECT id FROM ifrs18_account_mappings
    WHERE company_id=? AND account_code=? AND id<>?
      AND effective_from <= COALESCE(?, '9999-12-31')
      AND COALESCE(effective_to, '9999-12-31') >= ?`)
    .all(mapping.companyId, mapping.accountCode, mapping.id, mapping.effectiveTo || null, mapping.effectiveFrom);
  if (overlaps.length) throw new Error('El rango de vigencia se solapa con otro mapeo de esta cuenta; corrija el historial antes de guardar.');
  const write = db.prepare(`INSERT INTO ifrs18_account_mappings
    (id,company_id,account_code,category,effective_from,effective_to,status,rationale,reviewed_by,reviewed_at)
    VALUES(@id,@companyId,@accountCode,@category,@effectiveFrom,@effectiveTo,@status,@rationale,@reviewedBy,@reviewedAt)
    ON CONFLICT(id) DO UPDATE SET category=excluded.category,effective_from=excluded.effective_from,
      effective_to=excluded.effective_to,status=excluded.status,rationale=excluded.rationale,
      reviewed_by=excluded.reviewed_by,reviewed_at=excluded.reviewed_at
    WHERE ifrs18_account_mappings.company_id=excluded.company_id
      AND ifrs18_account_mappings.account_code=excluded.account_code`)
    ;
  const result = write.run({ ...mapping, effectiveTo: mapping.effectiveTo || null,
      rationale: mapping.rationale || '', reviewedBy: mapping.reviewedBy || null,
      reviewedAt: mapping.reviewedAt || null });
  if (result && Number(result.changes) === 0) throw new Error('El mapeo no se guardó: ID existente pertenece a otra empresa o cuenta.');
  const saved = db.prepare('SELECT company_id,account_code FROM ifrs18_account_mappings WHERE id=?').get(mapping.id);
  if (!saved || saved.company_id !== mapping.companyId || saved.account_code !== mapping.accountCode) {
    throw new Error('No se puede reutilizar un ID de mapeo para otra empresa o cuenta.');
  }
  return listIfrs18Mappings(db, mapping.companyId);
}

function validateIfrs18CompanyConfig(config) {
  if (!config || typeof config.companyId !== 'string' || !config.companyId.trim()) {
    throw new TypeError('La configuración NIIF 18 requiere companyId.');
  }
  if (!['IFRS_FULL', 'OTHER'].includes(config.adoptedFramework)) {
    throw new TypeError('Marco contable no reconocido para la configuración NIIF 18.');
  }
  if (!isIsoDate(config.adoptionEffectiveDate)) {
    throw new TypeError('Fecha de adopción NIIF 18 inválida.');
  }
  if (!['RESTATED_2026', 'NO_COMPARATIVE'].includes(config.comparativePolicy)) {
    throw new TypeError('Política comparativa inválida.');
  }
}

function saveIfrs18CompanyConfig(db, config) {
  validateIfrs18CompanyConfig(config);
  initializeIfrs18PresentationSchema(db);
  const statement = db.prepare(`
    INSERT INTO ifrs18_presentation_meta
      (company_id, schema_version, adopted_framework, adoption_effective_date, comparative_policy, updated_at)
    VALUES (@companyId, @schemaVersion, @adoptedFramework, @adoptionEffectiveDate, @comparativePolicy, datetime('now'))
    ON CONFLICT(company_id) DO UPDATE SET
      schema_version = excluded.schema_version,
      adopted_framework = excluded.adopted_framework,
      adoption_effective_date = excluded.adoption_effective_date,
      comparative_policy = excluded.comparative_policy,
      updated_at = datetime('now')
  `);
  statement.run({ ...config, schemaVersion: IFRS18_SCHEMA_VERSION });
}

module.exports = {
  IFRS18_SCHEMA_VERSION,
  initializeIfrs18PresentationSchema,
  validateIfrs18CompanyConfig,
  saveIfrs18CompanyConfig
};
