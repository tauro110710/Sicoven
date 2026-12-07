# Avance técnico — NIIF 18 en SICOVEN

Rama: `feature/ifrs18-presentation-2027`

## Incremento 1: modelo de dominio aislado

Se añadieron:

- `src/types/ifrs18Presentation.ts`
- `src/types/ifrs18Presentation.test.ts`

### Alcance implementado

El módulo introduce:
- Categorías de presentación `OPERATING`, `INVESTING`, `FINANCING`, `INCOME_TAX` y `DISCONTINUED_OPERATIONS`.
- Mapeo por cuenta con fecha de vigencia, estado de revisión/aprobación, fundamento y datos de auditoría.
- Resolución de mapeos activos por fecha; no elige arbitrariamente entre registros solapados.
- Cálculo de resultado de operación, resultado antes de financiación e impuesto, resultado antes de impuesto y resultado del periodo.
- Detección de cuentas sin mapeo o sin aprobación; el reporte final queda bloqueado mientras existan.
- Rechazo de fechas inválidas e importes no numéricos.
- Capa de presentación pura: no altera asientos ni saldos fuente.

### Pruebas preparadas

La suite cubre fechas calendario, vigencia de mapeos, subtotales/categorías, invariancia de los datos fuente, cuentas pendientes y entradas inválidas.

**Limitación actual:** el repositorio remoto se editó a través de GitHub API; en este entorno no se ha ejecutado localmente `npm test`, `npm run check:types` ni `npm run build`. Por tanto, las pruebas están añadidas pero aún no se declaran aprobadas.

## Siguientes incrementos

1. Validar el módulo con ejecución local de test, TypeScript y build.
2. Diseñar persistencia SQLite aditiva y migración segura para mappings/configuración por empresa.
3. UI de administración de mapeo con estados pendiente/revisado/aprobado.
4. Integrar la salida del motor con el Estado de Resultados existente y exportación PDF.
5. Construir comparativo 2026 reexpresado bajo presentación NIIF 18 y conciliación con reporte anterior.
6. Revisar IAS 7, MPM y notas requeridas en bloques separados.
7. Regresión completa y PR de revisión; no merge ni release sin aprobación.

El modelo de dominio no constituye por sí solo un reporte financiero NIIF 18 completo ni una certificación de cumplimiento.
