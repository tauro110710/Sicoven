# SICOVEN — Adaptación de presentación NIIF 18 (entrada 2027)

**Estado:** módulo base de presentación integrado en `main` mediante PR #231 (merge `b6d1a117ab74563e343a5793ba0cf363cb08fff0`). Implementación funcional parcial; no constituye certificación NIIF ni cumplimiento normativo completo.  
**Repositorio:** `tauro110710/Sicoven`  
**Fecha objetivo:** periodos anuales que comiencen el 01-01-2027 o después.  
**Alcance:** presentación y revelación; no altera asientos ni saldos fuente. El CI de PR aprobó tests, TypeScript y build en el SHA previo al merge; no se afirma validación de CI del merge SHA ni smoke test completo de instalador.

## 1. Norma y alcance

NIIF 18 sustituye IAS 1 y centra cambios en presentación y revelación, especialmente estructura del estado de resultados, categorías/subtotales, medidas de rendimiento definidas por la gerencia (MPM) y agregación/desagregación. No cambia por sí misma el reconocimiento o medición de partidas.

El estándar requiere retrospectividad según IAS 8. Para los estados anuales 2027 debe mostrarse el comparativo 2026 bajo la nueva presentación y conciliar cada partida del estado de resultados comparativo con su importe presentado anteriormente bajo IAS 1. La norma es efectiva para periodos anuales iniciados desde 01-01-2027; aplicación anticipada solo si la entidad la decide y revela.

La aplicabilidad de NIIF completas frente a VEN-NIF u otro marco de reporte debe quedar documentada por entidad y asesoría profesional. Sicoven puede ofrecer un motor de presentación NIIF 18 configurable, pero no debe autodeclarar que una entidad está obligada o certificada bajo NIIF completas.

## 2. Hallazgos iniciales del código (inspección estática)

- Aplicación Electron + React + TypeScript; persistencia operativa SQLite local.
- El núcleo contable usa `Company`, `Account`, `JournalEntry` y `JournalEntryItem` en `src/types/accounting.ts`.
- `Account.type` actualmente distingue ACTIVO, PASIVO, PATRIMONIO, INGRESOS, COSTOS y GASTOS. No es suficiente por sí solo para determinar las categorías NIIF 18.
- El catálogo base vive en `src/data/defaultChartOfAccounts.ts`; los códigos y nombres son estructurales y deben conservarse.
- `src/components/Balances/BalancesView.tsx` ya selecciona registros por empresa y ejercicio, calcula Balance de Comprobación/Ajustado/General y usa `buildIncomeStatementRows`.
- La selección temporal de situación y resultados ya distingue saldo acumulado de balance y actividad del ejercicio; el resultado excluye asientos de cierre.
- El proyecto ya contiene Estado de Cambios en el Patrimonio y estados de flujo de efectivo directo e indirecto, además de exportación PDF. Deben reutilizarse y validarse, no duplicarse.
- `Account.cashFlowActivity` y `cashFlowIndirectTreatment` son clasificaciones para NIC 7 y no deben reciclarse como clasificación de estado de resultados NIIF 18: las categorías de ambas normas no coinciden necesariamente.
- Hay historial de marcos contables por empresa (`accountingFramework`, `accountingFrameworkVersion`, `accountingFrameworkAdoptionDate`), evaluaciones de moneda funcional y control de cierre. La nueva presentación debe integrarse sin alterar esos controles ni los flujos fiscales.
- `pdfGenerator.ts` contiene exportaciones actuales. Debe añadirse una vía nueva/parametrizada, preservando los formatos existentes para ejercicios previos.

## 3. Modelo de clasificación propuesto

Añadir una clasificación contable independiente, versionada y con vigencia, que nunca se infiera únicamente por nombre/código de cuenta.

### Categorías del estado de resultados

- `OPERATING` — Operación
- `INVESTING` — Inversión
- `FINANCING` — Financiación
- `INCOME_TAX` — Impuesto a las ganancias
- `DISCONTINUED` — Operaciones discontinuadas

Los subtotales requeridos se calculan en la capa de presentación:
1. Resultado de operación.
2. Resultado antes de financiación e impuesto a las ganancias.
3. Resultado antes de impuesto a las ganancias (cuando corresponda según estructura).
4. Resultado de operaciones continuadas y resultado final del periodo.

La presentación exacta deberá seguir los requerimientos del estándar y sus excepciones, incluida la clasificación para entidades con actividades principales especificadas (por ejemplo, inversión en activos o financiación a clientes). No aplicar una regla genérica a todas las empresas.

### Desglose de gastos

Guardar la preferencia de presentación de gastos operativos por naturaleza, función o combinación permitida, con la desagregación requerida y la información explicativa correspondiente. No cambiar asientos ni transformar la contabilidad fuente.

### Configuración por empresa/periodo

Conceptualmente, cada entidad necesita:
- marco de reporte aplicable y versión normativa;
- fecha de adopción / periodo de vigencia;
- clasificación NIIF 18 por cuenta o línea de información, con evidencia de juicio y usuario clasificador cuando sea material;
- configuración sobre actividad principal especificada, si existe;
- formato de presentación de gastos;
- lista de MPM comunicadas públicamente y sus conciliaciones;
- estado de mapeo: pendiente o clasificado por el Contador;
- bitácora de cambios de clasificación.

No aplicar automáticamente un mapeo ambiguo. El Contador clasifica directamente las cuentas y, si falta información o hay una contradicción, el sistema muestra la cuenta pendiente y bloquea la emisión definitiva hasta completar el mapeo.

## 4. Reportes a construir/adaptar

1. **Estado de Resultados NIIF 18:** presentación por categorías y subtotales requeridos, en moneda de presentación autorizada y por periodo.
2. **Comparativo de Resultados:** 2027 con 2026 reexpresado bajo la nueva estructura, incluyendo conciliación línea por línea frente al formato anterior.
3. **Estado de Situación Financiera:** conservar el reporte actual; revisar títulos, agrupación y notas según el marco adoptado. NIIF 18 no ordena reconstruir el balance completo.
4. **Estado de Resultado Integral:** separar resultado del periodo y ORI, sin reclasificar ni alterar tratamientos de otras normas.
5. **Estado de Cambios en el Patrimonio:** reutilizar el reporte existente, verificar enlace con resultado, ORI, aportes/distribuciones y saldos inicial/final.
6. **Estado de Flujos de Efectivo:** revisar las modificaciones relacionadas de NIC 7, incluido el punto de partida del método indirecto desde resultado de operación y clasificación de intereses/dividendos conforme a las nuevas reglas aplicables. No copiar automáticamente categorías NIIF 18 al flujo de efectivo.
7. **Notas:** nuevas revelaciones de MPM, conciliaciones, políticas/juicios materiales y desgloses de gastos, cuando correspondan.
8. **PDF/Excel:** añadir reportes versionados, mantener exportaciones anteriores y rotular marco, periodo, moneda, comparativo y fecha de generación.

## 5. Activación por fecha (presentación, no contabilización)

Regla base:
- Periodos que terminan hasta 31-12-2026: presentación legacy por defecto.
- Periodos que comienzan desde 01-01-2027: presentación NIIF 18, si la entidad tiene el marco/configuración aprobados.
- 2027 y posteriores: comparativo obligatorio del periodo precedente reexpresado bajo NIIF 18 en los estados anuales.
- Reporte histórico 2026 puede generarse en su formato original y, en un modo separado, reexpresado como comparativo NIIF 18.
- Fecha del periodo contable determina el esquema; no la fecha de impresión.
- No activar anticipadamente por fecha de sistema ni cambiar el marco de adopción sin documentar la decisión contable y revelar si aplica.

## 6. Datos históricos y transición

- No editar asientos ni saldos fuente para reclasificar la presentación.
- El mapeo de cuentas debe permitir reconstruir la presentación 2026 desde los registros existentes.
- Guardar versión y vigencia del mapeo para que los reportes históricos sean reproducibles.
- Crear conciliación que muestre importe legacy 2026, importe reexpresado NIIF 18 y diferencia por línea/categoría; diferencias de presentación deben sumar cero sobre el resultado total, salvo ajustes normativos de medición reconocidos por separado y autorizados.
- Reporte 2027 debe mostrar notas y comparativos consistentes; advertir si el ejercicio 2026 no tiene clasificación completa.

## 7. Arquitectura recomendada

Separar capas:
- **Datos fuente:** SQLite / cuentas / asientos inmutables.
- **Clasificación:** mapeo versionado de cuentas/partidas, vigencia y juicio.
- **Motor de presentación:** transforma saldos/movimientos agregados en líneas NIIF 18, categorías y subtotales.
- **Validadores:** cuentas sin mapear, signos, categorías, consistencia de subtotales, conciliación con resultado contable y comparativos.
- **UI:** pantalla de parametrización y clasificación directa por el Contador; selector Legacy / NIIF 18 / comparativo transicional cuando corresponda al periodo y marco contable.
- **Exportación:** PDF/Excel con reportes claramente etiquetados.

La lógica debe residir en funciones de dominio testeables; no en cálculos exclusivos de componentes React ni en SQL de UI. Mantener aislamiento por empresa y transacciones SQLite.

## 8. Criterios de aceptación

- No hay cambios en asientos, saldo de cuentas, Diario, Mayor ni cierres al cambiar solo el modo de presentación.
- Reportes 2026 legacy permanecen idénticos al comportamiento actual.
- El informe NIIF 18 no se marca como completo si falta el marco contable definido o algún mapeo vigente.
- Cálculos de subtotal y total se validan con casos de prueba de operación/inversión/financiación/impuesto/discontinuadas y excepciones de actividad principal.
- Comparativo 2026 se genera desde registros existentes, con conciliación por línea y sin duplicar movimientos.
- Estado de flujo de efectivo sigue sus reglas NIC 7 propias.
- Reportes segregan empresa, ejercicio, moneda y versión normativa.
- Pruebas de migración SQLite, persistencia, backup/restore y actualización de escritorio.
- CI, TypeScript, build, suite focalizada/regresión y Windows installer pasan en el mismo SHA antes de merge.
- No se declara homologación, certificación NIIF ni aceptación profesional por el solo hecho de que el software compile.

## 9. Plan de ejecución por PR

**PR A — Base de dominio y configuración**
- Tipos de categoría NIIF 18, mapeo versionado y vigencia.
- Persistencia SQLite aditiva y migración segura.
- Validación de empresa/marco/fechas y cuentas pendientes.
- Pruebas unitarias e integración.

**PR B — Estado de Resultados NIIF 18**
- Motor de presentación y subtotales.
- Vista de reporte y exportación.
- Clasificación directa por el Contador; notas opcionales para justificar casos especiales.

**PR C — Transición y comparativos 2026**
- Selector de esquema por periodo.
- Comparativo reexpresado y conciliación IAS 1 vs NIIF 18.
- Controles de consistencia y pruebas retrospectivas.

**PR D — Estados y notas relacionadas**
- Revisión NIC 7, Estado de Resultado Integral, Patrimonio y revelaciones.
- MPM, desgloses y notas aplicables.
- Validación de reportes PDF/Excel y documentación.

**PR E — Endurecimiento y entrega**
- Regresión contable/fiscal, aislamiento multiempresa, SQLite upgrade, instalador.
- Manual de adopción, configuración y checklist de juicio profesional.
- PR abierta para revisión; no fusionar/publicar sin autorización.

## 10. Riesgos y asuntos que requieren juicio profesional

- Sicoven es un software venezolano VEN-NIF/SENIAT; la obligación de aplicar NIIF 18 debe determinarse según marco adoptado y jurisdicción/entidad, no asumirse por el software.
- La clasificación de intereses, diferencias de cambio, ingresos por inversiones, financiación a clientes y empresas con actividades principales especificadas puede depender de hechos y elecciones de política contable.
- NIIF 18 no es un simple cambio de etiquetas; requiere mapeo validado, desagregación, juicios y notas.
- La plantilla de cuentas predeterminada no basta para decidir la categoría: debe ser editable y configurada por el Contador de cada entidad.
- El Contador debe determinar el marco pertinente y los juicios de clasificación de cada entidad; el sistema no los presume ni exige un circuito de aprobación separado.

## 11. Fuentes normativas consultadas

- IASB / IFRS Foundation, IFRS 18: https://www.ifrs.org/issued-standards/list-of-standards/ifrs-18-presentation-and-disclosure-in-financial-statements/
- Texto del estándar, Apéndice C (vigencia y transición): https://efrag-website.azurewebsites.net/Assets/Download?AspxAutoDetectCookieSupport=1&assetUrl=%2Fsites%2Fwebpublishing%2FProject+Documents%2F2102021338185228%2Fifrs18+-+primary+financial+statements.pdf
- ESMA, Statement on the Implementation of IFRS 18 (2026): https://www.esma.europa.eu/sites/default/files/2026-02/ESMA32-193237008-9180_Public_Statement_IFRS_18.pdf

**Estado de avance (08-12-2026):** el módulo base descrito está integrado en `main` mediante PR #231. Incluye modelo y mapeos con vigencia, persistencia SQLite aditiva, IPC autenticado con empresa activa, UI de clasificación/MPM/estado NIIF 18, comparativo 2026, conciliación por cuenta y exportación PDF. CI remoto aprobó tests, TypeScript y build en el SHA de PR previo al merge; el workflow Windows finalizó con éxito, pero no se declara smoke test completo de instalación/upgrade ni CI posterior al merge. No se publicó instalador ni release.

**Limitaciones contables abiertas:**
- No está implementado el juicio/configuración por actividad principal especificada (invertir en activos o financiar clientes), ni sus excepciones de clasificación.
- El reporte requiere revisión específica del tratamiento/presentación de operaciones discontinuadas, impuesto relacionado y participación no controladora; no debe asumirse que una simple categoría general cubre todos los requisitos.
- El registro MPM no verifica automáticamente los criterios de NIIF 18 (incluida su comunicación pública fuera de estados financieros), ni garantiza la revelación completa aplicable.
- Falta configuración y verificación del desglose de gastos por naturaleza/función, notas y agregación/desagregación requerida.
- La transición 2026 se concilia por código de cuenta; requiere revisión profesional de conciliación completa por partidas/líneas del estado anterior y consistencia total.
- El PDF exporta una moneda a la vez; presentación dual Bs/USD no está implementada.
- Debe confirmarse marco contable por empresa (NIIF completas, VEN-NIF/FCCPV u otro) antes de afirmar aplicabilidad o conformidad.

El módulo es una base operativa de presentación, no una implementación NIIF 18 completa ni una certificación. Los juicios y clasificaciones contables corresponden al Contador de cada entidad.
