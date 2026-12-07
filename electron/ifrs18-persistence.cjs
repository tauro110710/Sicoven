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

function validateIfrs18CompanyConfig(config) {
  if (!config || typeof config.companyId !== 'string' || !config.companyId.trim()) {
    throw new TypeError('La configuración NIIF 18 requiere companyId.');
  }
  if (!['IFRS_FULL', 'OTHER'].includes(config.adoptedFramework)) {
    throw new TypeError('Marco contable no reconocido para la configuración NIIF 18.');
  }
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(config.adoptionEffectiveDate || '')) {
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
