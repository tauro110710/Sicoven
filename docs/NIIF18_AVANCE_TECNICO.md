# Avance técnico — NIIF 18 en SICOVEN

Rama: `feature/ifrs18-presentation-2027`

## Incremento 1: modelo de dominio aislado

Se añadieron:

- `src/types/ifrs18Presentation.ts`
- `src/types/ifrs18Presentation.test.ts`

### Alcance implementado

El módulo introduce:
- Categorías de presentación `OPERATING`, `INVESTING`, `FINANCING`, `INCOME_TAX` y `DISCONTINUED_OPERATIONS`.
- Mapeo por cuenta con fecha de vigencia y fundamento opcional, administrado directamente por el contador.
- Resolución de mapeos activos por fecha; no elige arbitrariamente entre registros solapados.
- Cálculo de resultado de operación, resultado antes de financiación e impuesto, resultado antes de impuesto y resultado del periodo.
- Detección de cuentas sin mapeo; el cálculo no inventa categorías y alerta por cuentas pendientes.
- Rechazo de fechas inválidas e importes no numéricos.
- Capa de presentación pura: no altera asientos ni saldos fuente.

### Pruebas preparadas

La suite cubre fechas calendario, vigencia de mapeos, subtotales/categorías, invariancia de los datos fuente, cuentas pendientes y entradas inválidas.

**Limitación actual:** el repositorio remoto se editó a través de GitHub API; en este entorno no se ha ejecutado localmente `npm test`, `npm run check:types` ni `npm run build`. Por tanto, las pruebas están añadidas pero aún no se declaran aprobadas.

## Siguientes incrementos

1. Validar el módulo con ejecución local de test, TypeScript y build.
2. Diseñar persistencia SQLite aditiva y migración segura para mappings/configuración por empresa.
3. UI de administración de mapeo con clasificación directa por el contador.
4. Integrar la salida del motor con el Estado de Resultados existente y exportación PDF.
5. Construir comparativo 2026 reexpresado bajo presentación NIIF 18 y conciliación con reporte anterior.
6. Revisar IAS 7, MPM y notas requeridas en bloques separados.
7. Regresión completa y PR de revisión; no merge ni release sin aprobación.

El modelo de dominio no constituye por sí solo un reporte financiero NIIF 18 completo ni una certificación de cumplimiento.

## Incremento 2: estructura SQLite aditiva (sin integración activa aún)

Se añadieron:

- `electron/ifrs18-persistence.cjs`
- `electron/ifrs18-persistence.test.cjs`

### Alcance

- Inicializador idempotente que crea tablas nuevas `ifrs18_presentation_meta`, `ifrs18_account_mappings`, `ifrs18_management_performance_measures` y `ifrs18_transition_reconciliations`.
- Índices para consulta por empresa, cuenta y periodos.
- Reglas de integridad para categorías, vigencias y fechas de períodos.
- Upsert parametrizado de configuración de adopción NIIF 18 por empresa.
- No abre ni elige una base de datos: el llamador debe suministrar la conexión SQLite activa del tenant.
- No modifica el esquema de asientos, los asientos históricos ni los saldos existentes.

### Salvaguarda de integración

La persistencia está aislada y **todavía no se invoca desde `electron/main.cjs` ni desde el runtime de empresa**. Antes de conectarla hay que revisar el flujo actual de `initializeTenantDatabase`, el mecanismo de IPC y la separación por tenant para garantizar que se ejecute en la base correcta y bajo sesión autorizada.

Se añadieron pruebas Node para el DDL idempotente, configuración inválida y upsert parametrizado. Tampoco se han ejecutado aún en un checkout local.

### Integración segura del esquema

El inicializador aditivo se conectó desde `electron/tenant-schema.cjs` al proceso `initializeTenantDatabase(db)`, junto a los demás módulos persistentes por empresa. La base suministrada sigue siendo la que resuelve el runtime de tenant; el módulo NIIF 18 no abre bases por su cuenta.

**Pendiente de validar con ejecución local:** arranque sobre instalación nueva, apertura de archivo SICOVEN existente, chequeo de integridad, migración multiempresa, test suite, type check y build. El siguiente paso es implementar IPC autenticado y UI de clasificación sin exponer acceso directo a SQLite desde React.

## Incremento 3: operaciones de persistencia para mapeos

El repositorio SQLite ya ofrece funciones para:
- Listar los mapeos de una empresa ordenados por cuenta y fecha.
- Validar y guardar un mapeo de cuenta/categoría con rango de vigencia.
- Rechazar periodos que se solapen para una misma cuenta y empresa.
- Fundamento opcional; sin usuario revisor ni fecha de aprobación.
- Evitar que un ID existente se reasigne a otra empresa o cuenta.
- Ejecutar escrituras parametrizadas, no interpolar los valores del usuario en SQL.

Se añadieron pruebas dirigidas a solapamientos, integridad de identidad y fundamento opcional.

**Aún no está expuesto por IPC al renderer ni hay una pantalla React de clasificación.** Es una capa de persistencia que necesita el siguiente paso de integración con sesión autenticada, tenant seleccionado y auditoría de usuario. No se debe marcar como funcionalidad visible terminada hasta completar ese flujo y ejecutar los tests.

## Incremento 4: IPC autenticado y puente Electron

Se añadieron e integraron:
- `electron/ifrs18-presentation-ipc.cjs`: handlers de listar/guardar mapeos.
- Registro de handlers en `electron/main.cjs`.
- Métodos `listIfrs18Mappings` y `saveIfrs18Mapping` en `electron/preload.cjs`.

Controles implementados:
- Sesión válida y licencia autorizada.
- Perfil con acceso completo (administrador).
- Operación contra la conexión SQLite del tenant activo.
- Comprobación de pertenencia de empresa al tenant activo.
- Al guardar, la persistencia conserva los metadatos técnicos existentes; no se requiere aprobación ni flujo de segundo usuario.

**Pendiente:** pantalla React, auditoría append-only explícita de cambios en mapeos, pruebas de IPC con runtime real y ejecución local de test/build. El bridge queda listo para que la interfaz no tenga acceso directo a SQLite.


## Incremento 5: interfaz de administración de mapeos (componente React preparado)

Se añadió `src/components/Balances/Ifrs18MappingManager.tsx` con:
- Selector de cuentas del catálogo contable existente.
- Clasificación en las cinco categorías NIIF 18, con explicación resumida.
- Fechas de vigencia y validación del rango.
- Fundamento/juicio contable opcional en la captura.
- Clasificación directa por el Contador; no hay circuito de aprobación.
- Consulta y guardado mediante el puente Electron, nunca con SQL desde el renderer.
- Tabla de mapeos registrados, alertas de error y advertencia de que no se genera todavía el Estado NIIF 18.

**Estado honesto:** el componente fue añadido al repositorio, pero aún no está montado en la navegación de SICOVEN ni validado con TypeScript/build. El siguiente paso es conectarlo a la sesión autenticada y al módulo de reportes, después de confirmar el contrato exacto del bridge y ejecutar los controles de calidad. No se debe presentar como pantalla accesible al usuario hasta ese punto.


## Incremento 6: integración en la aplicación

Se conectó el gestor React a `App.tsx` usando la empresa y el token de sesión activos, y se agregó en `Navbar.tsx` el acceso **Mapeo NIIF 18 · 2027**. El componente recibe las cuentas desde el catálogo existente y persiste mediante el puente Electron autenticado.

Esto ya deja la pantalla alcanzable desde la navegación de la aplicación en la rama de trabajo. **No equivale a un módulo de reporte financiero terminado:** el cálculo NIIF 18 todavía no se integra con los saldos reales del Estado de Resultados, comparativo 2026, PDF ni bloqueo de emisión por mapeos pendientes. La validación CI remota sobre el SHA `766400997ea45931fdc53bfe5510a23351c065a0` ya completó tests, TypeScript y build con éxito.


## Incremento 7: hoja de conciliación comparativa 2026

Se incorporó `src/types/ifrs18ComparativeReconciliation.ts`, función de presentación que concilia por código de cuenta el resultado legado de 2026 contra las líneas reclasificadas NIIF 18, calcula diferencias por línea y diferencia total, y alerta y bloquea la conciliación cuando hay cuentas sin mapeo. No altera asientos ni el reporte histórico original. Se añadieron tests para igualdad, bloqueo por clasificación incompleta, duplicidad de códigos y preservación de la fuente.

**Limitación funcional actual:** este helper no está aún conectado a los datos del libro ni a la pantalla de reportes. La comparación debe calcularse con mapeos válidos para la fecha comparativa (2026-12-31) y no con el mapeo 2027 por defecto. Falta integrar la generación del estado y conciliación con el módulo de balances/PDF, ejecutar tests/typecheck/build y revisar criterio profesional de clasificación.


## Incremento 8: presentación conectada a saldos reales del Estado de Resultados

Se añadió `src/components/Balances/Ifrs18StatementView.tsx` y se integró en `BalancesView.tsx` como una nueva pestaña **Estado de resultados NIIF 18**. El componente:
- Recibe las líneas reales del ejercicio, calculadas por el motor contable central y reexpresadas a la escala del reporte.
- Convierte ingresos en contribución positiva y costos/gastos en contribución negativa para la capa de presentación.
- Consulta mapeos vigentes desde SQLite mediante el bridge autenticado de la empresa activa.
- Presenta categorías y subtotales de operación, antes de financiación e impuesto, antes de impuesto y resultado del período.
- Bloquea la emisión final visual si hay cuentas sin mapeo o sin mapeo; muestra los códigos pendientes.
- Mantiene la presentación histórica VEN-NIF/NIC 1 y los asientos sin modificación.

Se pasó el token de sesión al módulo de balances desde `App.tsx`.

**Pendientes de este incremento:** verificar el contrato de datos del IPC con instalación real, revisar que el reporte tenga columnas de moneda dual equivalentes al resto de balances, integrar PDF/exportación y comprobar el cálculo con cuentas clasificadas de naturaleza mixta (por actividad). No se declara validado por compilación: tests, typecheck y build aún no se han ejecutado localmente.


## Incremento 9: comparativo 2026 conectado a reportes

La vista NIIF 18 recibe ahora líneas comparativas 2026 calculadas directamente del libro del ejercicio anterior con la escala propia de 2026, y construye la reclasificación con mapeos vigentes a 2026-12-31. La pantalla presenta una conciliación por código de cuenta entre importe histórico, importe de presentación NIIF 18 y diferencia, más totales. Si falta clasificación, muestra alertas; no presume que los mapeos de 2027 aplican retroactivamente.

Se ajustó además el cálculo de las líneas actuales y comparativas para usar la moneda seleccionada (Bs. o USD). **La vista todavía no tiene columnas duales simultáneas Bs/USD ni exportación PDF NIIF 18.**

Pendiente de validación técnica local: tests, typecheck, build y revisión de fórmulas en conjunto con el módulo contable real. La integración usa los campos de saldo reexpresado disponibles, pero debe probarse con compañías de datos reales y periodos comparativos.


## Incremento 10: exportación PDF del Estado NIIF 18

Se agregó `exportIfrs18StatementPdf` al generador de documentos existente y se incorporó el botón **Exportar PDF** en la pestaña Estado de Resultados NIIF 18.

El PDF incluye:
- Encabezado SICOVEN con datos de la empresa y fecha de presentación.
- Líneas de cuentas agrupadas por categoría NIIF 18 y subtotal por categoría.
- Subtotales principales y resultado del período.
- Aviso destacado de cuentas sin clasificación cuando el informe aún está incompleto.
- Hoja separada con conciliación comparativa 2026: importe histórico, presentación NIIF 18 y diferencia; alerta de mapeo pendiente cuando corresponda.
- Descarga por el mecanismo común del sistema, incluido el puente de guardado de Electron.

La exportación es de presentación; no genera asientos ni cambia el Estado histórico. La moneda exportada es la seleccionada en la vista (Bs. o USD), no una columna dual simultánea.

**Validación CI remota:** el workflow `SICOVEN CI` se ejecutó sobre el commit `766400997ea45931fdc53bfe5510a23351c065a0` y finalizó `success`. La suite automatizada, TypeScript y build completaron correctamente en ese SHA. Evidencia: run `47872058834`, artifact `SICOVEN-verification-766400997ea45931fdc53bfe5510a23351c065a0`.


## Incremento 11: revisión estática del enlace del reporte

Se detectó y corrigió un defecto de integración en `Ifrs18StatementView.tsx`: el componente utilizaba la empresa activa al exportar el PDF, pero su contrato de props no la declaraba. Se añadió `company: Company` al contrato. También se eliminó una secuencia literal `\\n` incrustada en la declaración de estado React que habría invalidado el archivo TSX.

**Resultado:** corrección guardada en la rama de trabajo. La CI remota sobre el SHA `766400997ea45931fdc53bfe5510a23351c065a0` completó TypeScript y build con éxito.

## Revisión de alcance pendiente

- MPM está creada solo como estructura SQLite; todavía no hay flujo funcional de captura, cálculo, conciliación y revelación en la interfaz. La estructura heredada incluye campos de aprobación que no deben convertirse en requisito operativo: SICOVEN es manejado directamente por el contador.
- La conciliación comparativa 2026 depende de clasificaciones explícitas vigentes al 31-12-2026; no se deben aplicar automáticamente mapeos iniciados en 2027.
- La exportación NIIF 18 presenta una moneda a la vez. La salida dual Bs/USD debe tratarse como mejora separada y probarse contra la política monetaria ya existente.
- Falta validación profesional de las categorías según la naturaleza de actividades de cada entidad, y confirmar el marco contable aplicable antes de declarar conformidad normativa.


## Incremento 12: captura y persistencia de MPM

- Se incorporaron validadores y funciones SQLite para listar y guardar medidas del rendimiento definidas por la gerencia, con aislamiento por empresa activa.
- Se añadió IPC seguro de lectura/escritura MPM y métodos al preload de Electron.
- Se agregó pantalla `Ifrs18MpmManager.tsx` y navegación `MPM · Revelaciones NIIF 18`.
- La pantalla permite definir nombre, período, definición, método de cálculo, importe, conciliación por líneas Concepto | Importe, efecto fiscal, efecto de participación no controladora y razón de uso; carga, edita y guarda registros.
- Se conserva el estado técnico heredado de la tabla para compatibilidad de bases existentes, pero el flujo del contador no exige aprobación ni segundo usuario. Los registros nuevos se guardan como DRAFT.
- La captura es documentación de preparación: no confirma por sí sola que una medida satisfaga la definición normativa de MPM ni genera certificación de cumplimiento.

Commits: `f6d108e` persistencia; `46133c0` IPC; `bf25f3c` preload; `949663d` interfaz; `c14e457` conexión App; `68da11c` navegación; `2277b0e` corrección TSX.

**Validación CI remota:** run `47872058834` sobre SHA `766400997ea45931fdc53bfe5510a23351c065a0` pasó suite, TypeScript y build. Los cambios posteriores de documentación no alteran el código; la CI del SHA actual aún debe confirmarse.


## Incremento 13: revisión de alcance MPM y limitaciones de presentación

Revisión estática del estado actual:

- La pantalla MPM permite capturar medida, definición, método, importe, conciliación, efecto fiscal, efecto de participación no controladora y razón de uso; se guarda por empresa en SQLite y permite editar.
- La captura MPM aún no se incluye automáticamente en el PDF del Estado NIIF 18 ni en una nota/revelación exportable independiente. Debe tratarse como registro de preparación, no como revelación financiera terminada.
- El motor NIIF 18 calcula subtotales generales a partir de cinco categorías. No incorpora todavía el juicio de “actividad principal especificada” ni el tratamiento particular de entidades que invierten en activos o financian clientes; el Contador debe identificar esos casos y el diseño requiere una extensión antes de considerarlo completo.
- Operaciones discontinuadas se agregan como una categoría de presentación, pero el módulo no verifica por sí mismo que los importes se presenten netos de impuesto ni que los efectos fiscales asociados estén segregados correctamente. Se requiere una validación de la clasificación de las partidas y de la información suministrada.
- El comparativo 2026 es una hoja por código de cuenta que demuestra reclasificación de importes desde el Estado histórico hacia categorías NIIF 18; no es una conciliación automática de todas las líneas agregadas del Estado IAS 1 ni una prueba independiente de ajustes de medición/transición. La suma de diferencias debe ser cero si solo hay reclasificación; una diferencia distinta de cero debe investigarse y no etiquetarse como mero cambio de presentación.

Estas limitaciones se mantienen visibles; no se generan valores ni juicios contables automáticamente para suplir datos ausentes.
