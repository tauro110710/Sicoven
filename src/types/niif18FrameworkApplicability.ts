/**
 * Applicability gate for NIIF 18 presentation features.
 * Framework is never inferred from industry, size, tax status or business activity.
 */
export type AccountingFrameworkChoice = 'VEN_NIF_GE' | 'VEN_NIF_PYME' | 'IFRS_FULL' | 'OTHER';
export type FrameworkAdoptionProfile = {
  framework?: AccountingFrameworkChoice | null;
  frameworkVersion?: string | null;
  adoptionDate?: string | null;
  niif18EarlyAdoption?: boolean;
  niif18EffectiveDate?: string | null;
};
export type Niif18Applicability =
  | { status: 'UNCONFIRMED_FRAMEWORK'; enabled: false; reason: string }
  | { status: 'NOT_FULL_IFRS'; enabled: false; reason: string }
  | { status: 'NOT_YET_ADOPTED'; enabled: false; reason: string }
  | { status: 'AVAILABLE_FOR_EARLY_ADOPTION'; enabled: true; reason: string }
  | { status: 'EFFECTIVE'; enabled: true; reason: string };
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const NIIF18_START = '2027-01-01';
function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
/** Pure decision helper; caller supplies documented framework and report date. */
export function resolveNiif18Applicability(profile: FrameworkAdoptionProfile | null | undefined, reportDate: string): Niif18Applicability {
  if (!validDate(reportDate)) throw new TypeError('La fecha del período contable debe tener formato YYYY-MM-DD y ser válida.');
  if (!profile?.framework) return { status: 'UNCONFIRMED_FRAMEWORK', enabled: false, reason: 'El marco contable de la empresa no está documentado. Confirme VEN-NIF, NIIF completas u otro marco antes de habilitar NIIF 18.' };
  if (profile.framework !== 'IFRS_FULL') return { status: 'NOT_FULL_IFRS', enabled: false, reason: 'NIIF 18 completa no se activa para este marco. Se conserva la presentación contable ordinaria aplicable a la empresa.' };
  if (profile.niif18EarlyAdoption === true) {
    if (!validDate(profile.adoptionDate)) return { status: 'NOT_YET_ADOPTED', enabled: false, reason: 'La adopción anticipada requiere una fecha de adopción documentada y válida.' };
    if (profile.adoptionDate > reportDate) return { status: 'NOT_YET_ADOPTED', enabled: false, reason: 'La fecha del período es anterior a la adopción anticipada documentada.' };
    return { status: 'AVAILABLE_FOR_EARLY_ADOPTION', enabled: true, reason: 'NIIF 18 está habilitada por adopción anticipada expresa; validar transición y revelaciones requeridas.' };
  }
  const effectiveDate = validDate(profile.niif18EffectiveDate) ? profile.niif18EffectiveDate : NIIF18_START;
  if (reportDate < effectiveDate) return { status: 'NOT_YET_ADOPTED', enabled: false, reason: 'NIIF 18 no está vigente para este período; fecha de aplicación general: ' + effectiveDate + '.' };
  return { status: 'EFFECTIVE', enabled: true, reason: 'Período desde la fecha de aplicación documentada de NIIF 18; completar evaluación, mapeos y revelaciones antes de emitir.' };
}
