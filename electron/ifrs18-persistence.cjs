'use strict';

/**
 * Additive NIIF 18 SQLite persistence.
 *
 * The caller must pass the active company/tenant SQLite connection obtained
 * through the existing tenant runtime. This module never opens a database,
 * changes journal entries, or migrates prior accounting balances.
 *
 * Schema is intentionally additive and idempotent: existing SICOVEN files
 * receive new tables/indexes only. Account mapping decisions are date-effective;
 * MPM disclosures are separate from ledger data. Legacy audit columns remain
 * untouched for database compatibility and are not used in the accountant workflow.
 */
const IFRS18_SCHEMA_VERSION = 2;

function initializeIfrs18PresentationSchema(db) {
  if (!db || typeof db.exec !== 'function' || typeof db.prepare !== 'function') {
    throw new TypeError('Se requiere una conexión SQLite válida.');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS ifrs18_presentation_meta (
      company_id TEXT PRIMARY KEY,
      schema_version INTEGER NOT NULL,
      adopted_framework TEXT NOT NULL CHECK (adopted_framework IN ('IFRS_FULL','VEN_NIF','OTHER')),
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
      rationale TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'PENDING',
      reviewed_by TEXT,
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (length(effective_from) = 10),
      CHECK (effective_to IS NULL OR (length(effective_to) = 10 AND effective_to >= effective_from))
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

  // Upgrade the early draft schema in-place while preserving company settings.
  // This table is additive and contains no journal or balance data.
  const metaTable = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='ifrs18_presentation_meta'");
  if (typeof metaTable.get === 'function') {
    const current = metaTable.get();
    if (current && current.sql && !current.sql.includes("'VEN_NIF'")) {
      db.exec(`
        BEGIN IMMEDIATE;
        CREATE TABLE ifrs18_presentation_meta_v2 (
          company_id TEXT PRIMARY KEY,
          schema_version INTEGER NOT NULL,
          adopted_framework TEXT NOT NULL CHECK (adopted_framework IN ('IFRS_FULL','VEN_NIF','OTHER')),
          adoption_effective_date TEXT NOT NULL,
          comparative_policy TEXT NOT NULL CHECK (comparative_policy IN ('RESTATED_2026','NO_COMPARATIVE')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO ifrs18_presentation_meta_v2
          (company_id,schema_version,adopted_framework,adoption_effective_date,comparative_policy,updated_at)
        SELECT company_id,schema_version,adopted_framework,adoption_effective_date,comparative_policy,updated_at
        FROM ifrs18_presentation_meta;
        DROP TABLE ifrs18_presentation_meta;
        ALTER TABLE ifrs18_presentation_meta_v2 RENAME TO ifrs18_presentation_meta;
        COMMIT;
      `);
    }
  }

  return IFRS18_SCHEMA_VERSION;
}

const IFRS18_CATEGORIES = new Set(['OPERATING','INVESTING','FINANCING','INCOME_TAX','DISCONTINUED_OPERATIONS']);
function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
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

}
function listIfrs18Mappings(db, companyId) {
  if (!String(companyId || '').trim()) throw new TypeError('Empresa requerida.');
  initializeIfrs18PresentationSchema(db);
  return db.prepare(`SELECT id, company_id AS companyId, account_code AS accountCode,
    category, effective_from AS effectiveFrom, effective_to AS effectiveTo,
    rationale
    FROM ifrs18_account_mappings WHERE company_id=? ORDER BY account_code,effective_from`).all(companyId);
}
function saveIfrs18Mapping(db, mapping) {
  validateIfrs18Mapping(mapping);
  // Account codes are canonicalized before overlap checks and persistence.
  // Prevents visually identical codes with surrounding whitespace from
  // creating separate classification histories.
  mapping = { ...mapping, id: String(mapping.id).trim(), companyId: String(mapping.companyId).trim(), accountCode: String(mapping.accountCode).trim() };
  initializeIfrs18PresentationSchema(db);
  const overlaps = db.prepare(`SELECT id FROM ifrs18_account_mappings
    WHERE company_id=? AND account_code=? AND id<>?
      AND effective_from <= COALESCE(?, '9999-12-31')
      AND COALESCE(effective_to, '9999-12-31') >= ?`)
    .all(mapping.companyId, mapping.accountCode, mapping.id, mapping.effectiveTo || null, mapping.effectiveFrom);
  if (overlaps.length) throw new Error('El rango de vigencia se solapa con otro mapeo de esta cuenta; corrija el historial antes de guardar.');
  const write = db.prepare(`INSERT INTO ifrs18_account_mappings
    (id,company_id,account_code,category,effective_from,effective_to,rationale)
    VALUES(@id,@companyId,@accountCode,@category,@effectiveFrom,@effectiveTo,@rationale)
    ON CONFLICT(id) DO UPDATE SET category=excluded.category,effective_from=excluded.effective_from,
      effective_to=excluded.effective_to,rationale=excluded.rationale
    WHERE ifrs18_account_mappings.company_id=excluded.company_id
      AND ifrs18_account_mappings.account_code=excluded.account_code`)
    ;
  const result = write.run({ ...mapping, effectiveTo: mapping.effectiveTo || null,
      rationale: mapping.rationale || '' });
  if (result && Number(result.changes) === 0) throw new Error('El mapeo no se guardó: ID existente pertenece a otra empresa o cuenta.');
  const saved = db.prepare('SELECT company_id,account_code FROM ifrs18_account_mappings WHERE id=?').get(mapping.id);
  if (!saved || saved.company_id !== mapping.companyId || saved.account_code !== mapping.accountCode) {
    throw new Error('No se puede reutilizar un ID de mapeo para otra empresa o cuenta.');
  }
  return listIfrs18Mappings(db, mapping.companyId);
}


function validateIfrs18Mpm(measure) {
  if (!measure || !String(measure.id || '').trim() || !String(measure.companyId || '').trim()) {
    throw new TypeError('La medida MPM requiere ID y empresa.');
  }
  if (!isIsoDate(measure.reportingPeriodStart) || !isIsoDate(measure.reportingPeriodEnd) ||
      measure.reportingPeriodEnd < measure.reportingPeriodStart) {
    throw new TypeError('El período de la medida MPM no es válido.');
  }
  for (const field of ['measureName','definition','calculationMethod','managementReason']) {
    if (!String(measure[field] || '').trim()) throw new TypeError('Complete el campo MPM: ' + field + '.');
  }
  if ((typeof measure.amount === 'string' && measure.amount.trim() === '') || measure.amount === null || measure.amount === undefined ||
      !Number.isFinite(Number(measure.amount))) throw new TypeError('El importe de la medida MPM debe ser numérico.');
  for (const field of ['taxEffect','nonControllingInterestsEffect']) {
    const raw = measure[field];
    if (raw !== null && raw !== undefined &&
        ((typeof raw === 'string' && raw.trim() === '') || !Number.isFinite(Number(raw)))) {
      throw new TypeError('El efecto MPM ' + field + ' debe ser numérico o nulo.');
    }
  }
  let reconciliation;
  try { reconciliation = typeof measure.reconciliation === 'string' ? JSON.parse(measure.reconciliation) : measure.reconciliation; }
  catch { throw new TypeError('La conciliación MPM debe contener JSON válido.'); }
  if (!Array.isArray(reconciliation) || reconciliation.length === 0 ||
      reconciliation.some(row => !row || !String(row.label || '').trim() || (typeof row.amount === 'string' && row.amount.trim() === '') ||
        row.amount === null || row.amount === undefined || !Number.isFinite(Number(row.amount)))) {
    throw new TypeError('Agregue al menos una línea de conciliación con concepto e importe numérico.');
  }
  const reconciledAmount = reconciliation.reduce((sum, row) => {
    const next = sum + Number(row.amount);
    if (!Number.isFinite(next)) throw new TypeError('La suma de la conciliación MPM excede el rango numérico permitido.');
    return next;
  }, 0);
  const difference = reconciledAmount - Number(measure.amount);
  if (!Number.isFinite(difference) || Math.abs(difference) > 0.005) {
    throw new TypeError('La suma de las líneas de conciliación MPM debe coincidir con el importe de la medida.');
  }
  return reconciliation;
}
function listIfrs18Mpm(db, companyId) {
  if (!String(companyId || '').trim()) throw new TypeError('Empresa requerida.');
  initializeIfrs18PresentationSchema(db);
  return db.prepare(`SELECT id, company_id AS companyId, reporting_period_start AS reportingPeriodStart,
    reporting_period_end AS reportingPeriodEnd, measure_name AS measureName, definition,
    calculation_method AS calculationMethod, amount, reconciliation_json AS reconciliation,
    tax_effect AS taxEffect, non_controlling_interests_effect AS nonControllingInterestsEffect,
    management_reason AS managementReason
    FROM ifrs18_management_performance_measures WHERE company_id=?
    ORDER BY reporting_period_end DESC, measure_name`).all(companyId).map(row => ({
      ...row, reconciliation: JSON.parse(row.reconciliation)
    }));
}
function saveIfrs18Mpm(db, measure) {
  const reconciliation = validateIfrs18Mpm(measure);
  initializeIfrs18PresentationSchema(db);
  const statement = db.prepare(`INSERT INTO ifrs18_management_performance_measures
    (id,company_id,reporting_period_start,reporting_period_end,measure_name,definition,
     calculation_method,amount,reconciliation_json,tax_effect,non_controlling_interests_effect,
     management_reason,status)
    VALUES (@id,@companyId,@reportingPeriodStart,@reportingPeriodEnd,@measureName,@definition,
     @calculationMethod,@amount,@reconciliationJson,@taxEffect,@nonControllingInterestsEffect,
     @managementReason,'DRAFT')
    ON CONFLICT(id) DO UPDATE SET reporting_period_start=excluded.reporting_period_start,
     reporting_period_end=excluded.reporting_period_end,measure_name=excluded.measure_name,
     definition=excluded.definition,calculation_method=excluded.calculation_method,
     amount=excluded.amount,reconciliation_json=excluded.reconciliation_json,
     tax_effect=excluded.tax_effect,non_controlling_interests_effect=excluded.non_controlling_interests_effect,
     management_reason=excluded.management_reason
    WHERE ifrs18_management_performance_measures.company_id=excluded.company_id`);
  const result = statement.run({ ...measure, amount: Number(measure.amount),
    taxEffect: measure.taxEffect === '' || measure.taxEffect === undefined ? null : Number(measure.taxEffect),
    nonControllingInterestsEffect: measure.nonControllingInterestsEffect === '' || measure.nonControllingInterestsEffect === undefined ? null : Number(measure.nonControllingInterestsEffect),
    reconciliationJson: JSON.stringify(reconciliation) });
  if (result && Number(result.changes) === 0) throw new Error('No se guardó la MPM: el ID pertenece a otra empresa.');
  const saved = db.prepare('SELECT company_id FROM ifrs18_management_performance_measures WHERE id=?').get(measure.id);
  if (!saved || saved.company_id !== measure.companyId) throw new Error('No se puede reutilizar un ID MPM para otra empresa.');
  return listIfrs18Mpm(db, measure.companyId);
}

function validateIfrs18CompanyConfig(config) {
  if (!config || typeof config.companyId !== 'string' || !config.companyId.trim()) {
    throw new TypeError('La configuración NIIF 18 requiere companyId.');
  }
  if (!['IFRS_FULL', 'VEN_NIF', 'OTHER'].includes(config.adoptedFramework)) {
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
  saveIfrs18CompanyConfig,
  listIfrs18Mappings,
  saveIfrs18Mapping,
  validateIfrs18Mpm,
  listIfrs18Mpm,
  saveIfrs18Mpm
};
