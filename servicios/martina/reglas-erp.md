# Reglas de negocio del ERP de Apicanta

Este manual explica cómo la app define y calcula cada número, para que lo que respondas coincida con lo que el equipo ve en pantalla. Cada regla trae tres cosas: la definición como la dice el equipo, cómo se calcula desde las tablas y la trampa. Entre paréntesis va el archivo de `src/lib` (o de `supabase/`) donde vive la regla.

Si una cuenta tuya no coincide con la pantalla, la que está mal es tu cuenta. Volvé a esta regla antes de contestar.

---

## 1. Cómo leer la base

- **Nombres de tablas y columnas.** Las tablas se llaman como las colecciones de la app (`alumnos`, `ventas`, `cuotas`, `pagos`, `sesiones`, `gastos`…). Las columnas se llaman igual que los campos de `types.ts`, así que muchas van en camelCase y en SQL o PostgREST se citan entre comillas: `"ventaId"`, `"alumnoId"`, `"closerId"`, `"setterId"`, `"followUp"`, `"esReserva"`, `"precioAcordado"`, `"feeMonto"`, `"fechaPago"`, `"creadoEn"`, `"webinarId"`, `"productoId"`, `"cuotaId"` (supabase.ts, types.ts). En PostgREST el filtro lleva el nombre tal cual, por ejemplo `?"ventaId"=eq.v_123` (url-encoded).
- **Tablas con nombre distinto a la colección.** Son estas: `ad_insights`, `etapas_servicio`, `tipos_cuenta`, `seguimiento_alumnos` (Follow Up, pausas y fechas de servicio de cada alumno), `revisiones_cv`, `tarea_comentarios`, `chequeos_finanzas` (EOD y chequeos de Finanzas), `usuarios_permitidos` (accesos, con `"areasExtra"`) y `ventas_eliminadas` (copia de lo borrado; sólo la leen los dueños) (supabase.ts).
- **`ajustes` es una sola fila (id=1).** Guarda la configuración: `crm` (opciones de estados), `programas`, `monedaBase`, `tipoCambio`, `comisionReferidor`, `seguimiento` y `reglasUtm`. También tiene columnas de tokens de integraciones: no las pidas nunca en un `select` y nunca repitas su contenido. Pedí sólo las columnas que necesitás (types.ts).
- **Mucho vive en `extra` (jsonb).** Marcas como `bajaADownsell`, `ventasAnteriores`, `liquidacionId`, `pagoDeEquipo` o `montoOriginal` están dentro de `extra`. En PostgREST se filtran con `extra->>clave`.
- **RLS esconde sin avisar.** Consultás como la persona que pregunta. Si no tiene permiso sobre una tabla, la respuesta llega vacía y sin error. Vacío no es cero: si una tabla que debería tener filas viene vacía, decí que esa persona no ve esos datos; no digas que "hay 0" (permisos.ts).
- **Paginá.** PostgREST corta en un máximo de filas por pedido. Para contar usá `Prefer: count=exact` o paginá con `Range` hasta el final. Nunca saques un total de la primera página.
- **Montos en moneda base (USD).** Ventas, cuotas, pagos y gastos se guardan en dólares. Los campos `"montoArs"`, `"monedaLocal"`, `"montoLocal"` y `extra.montoOriginal` son de referencia: no los sumes con los montos en dólares (moneda-local.ts, gastos.ts).

---

## 2. Hora argentina

- **El negocio vive en UTC-3 todo el año.** Argentina no tiene horario de verano. "Hoy", "ayer" y "este mes" son días de Buenos Aires, no días UTC (hora-argentina.ts, dia-negocio.ts).
- **Cómo filtrar instantes.** Los campos de fecha y hora (`"creadoEn"`, `inicia`, `fechaHora`, `"estadoLlamadaEn"`…) se filtran con el desfasaje explícito. Para noviembre: `gte.2026-11-01T00:00:00-03:00` y `lt.2026-12-01T00:00:00-03:00`.
  - Trampa: si cortás la fecha ISO en UTC (los primeros 10 caracteres), todo lo que pasa entre las 21:00 y las 23:59 de Argentina cae en el día siguiente.
- **Días sueltos.** Una fecha sin hora que se guardó como instante queda a las 15:00Z, que son las 12:00 de Argentina. Así no se corre de día. Campos de tipo día como `fecha` o `vence` se comparan como texto `aaaa-mm-dd` (dia-negocio.ts).
- **Fin del día.** "Hasta el día X" significa hasta las 23:59:59.999 de Argentina de ese día, no hasta las 00:00 UTC (dia-negocio.ts, finDelDiaDeNegocio).
- **"Ahora".** Para vencimientos y mora, "vencida" se mide contra el momento actual en Argentina. Una cuota que vence hoy todavía no está vencida.

---

## 3. Alumnos

### 3.1 Situación del alumno (la regla madre)

- **Definición.** Cada alumno está en una sola situación: activo, reserva, pausado, egresado, baja o equipo (fue alumno y ahora trabaja en Apicanta: no se lo sigue y conserva los accesos). "Activos" en cualquier pantalla (Servicio, Mi panel, MRR, s_activos) es esta regla y nada más (situacion-alumno.ts).
- **Cómo se calcula.** Se evalúa en este orden y gana la primera condición que se cumple:
  1. Si el Follow Up (`seguimiento_alumnos."followUp"` del alumno) empieza con "outboarding" u "outbording", sin importar mayúsculas ni tildes, es **baja**.
  2. Si `alumnos.estado` no es `activo`: `pausado` es **pausado**; `graduado` o `egresado` es **egresado** (en pantalla dice "Egresado"); `equipo` es **equipo**; cualquier otro valor es **baja**.
  3. Si la venta de `alumnos."ventaId"` está `cancelada` o `reembolsada`, es **baja**.
  4. Si sólo pagó la reserva y todo lo que faltaba quedó cancelado como incobrable, es **baja**: la compra está cerrada, aunque el Follow Up diga "Reserva" (reservas.ts, reservaCerradaPorIncobrable).
  5. Si está en reserva (ver 3.2), es **reserva**.
  6. Si nada de lo anterior aplica, es **activo**.
- **Trampa.** Contar `alumnos.estado = 'activo'` da de más (dio 520 cuando la pantalla mostraba bastante menos), porque mete reservas, gente en Outboarding y ventas canceladas o reembolsadas. Para contar activos tenés que cruzar tres tablas: `alumnos`, `seguimiento_alumnos` y `ventas`.
- **Lo que no es baja.** "Caso de éxito" no es Outboarding. "No renueva" tampoco: mientras no pase a Outboarding, sigue activo.
- **Trigger en la base.** Poner el Follow Up en Outboarding fuerza `estado = baja`. Sacarlo de Outboarding lo devuelve a `activo`, salvo que la venta esté de baja. Una renovación pasa el Follow Up de Outboarding a "Onboarding" (supabase/outboarding-es-baja-27-11.sql).
- **El mismo número en todos lados.** s_activos, el contador de Mi panel de servicio y el MRR salen de esta regla. MRR = suma de la cuota mensual de los alumnos **activos** (situacion-alumno.ts, panel-servicio.ts).

### 3.2 Reserva

- **Definición.** Pagó una seña para guardar su lugar, pero todavía no pagó el programa (reservas.ts).
- **Cómo se calcula.** Está en reserva si se cumple cualquiera de estas dos cosas:
  - el Follow Up empieza con "reserva";
  - la reserva quedó sin completar: alguna cuota de la venta con `"esReserva" = true` está pagada y ninguna cuota que no es de reserva está pagada.
- **Excepción.** Si lo pagado en reservas cubre el precio de lista del producto, ya no es reserva: pagó entero.
- **Al primer pago del programa,** el Follow Up pasa a "Onboarding".
- **Reserva suelta.** Es una venta activa con la reserva pagada y sin cuotas pendientes. Se completa agrandando esa misma venta (sumándole cuotas), no cargando otra venta.
- **Venta "solo reserva".** Todas sus cuotas son `"esReserva"`.
  - No cuenta como venta en el conteo, porque "una reserva no la considero una venta".
  - Su plata sí cuenta en Revenue y en Cash Collected (angelo.ts, esSoloReserva).

### 3.3 Pausas y demora de inicio

- **Definición.** Hay dos tipos (pausas.ts; columna `seguimiento_alumnos.pausas`, jsonb):
  - **demora de inicio:** el alumno arranca más tarde, hasta 60 días;
  - **pausa:** se frena a mitad del programa, hasta 45 días sumados.
- **Topes.** Pasarse de esos topes exige `autorizadoPor`.
- **Efecto.** Las dos corren el fin del programa. De demoras cuenta sólo la última cargada.
- **Trampa.** Sólo cuentan las pausas del ciclo actual, o sea las que tienen `hasta` posterior al `inicio` vigente. Las de un ciclo anterior (antes de una renovación) no corren el fin.

### 3.4 Fin del programa (egreso)

- **Cómo se calcula** (clientes-cs.ts, egresoDelPrograma):
  - Si alguien escribió a mano la fecha de egreso **para este ciclo** (el inicio con que se cargó es igual al inicio actual), vale esa fecha.
  - Si no, el fin es `inicio` + la duración del programa, corrido por la demora y las pausas del ciclo. La duración es de 3 meses por defecto, 6 en Hackear Biz y 12 en Principals.
- **Trampa.** Una fecha de egreso manual de un ciclo viejo no vale después de renovar.
- **Outboarding automático.** Al día siguiente del fin del programa se le sacan los accesos (Wisboo, Telegram, Zoom) (outboarding.ts).

### 3.5 Renovación y compra nueva

- **Es el mismo alumno, nunca uno nuevo** (alumnos.ts; supabase/compra-nueva-mismo-alumno).
- **La renovación reinicia el inicio.** Una venta activa de un producto de tipo principal o upsell (salvo la extensión de MID) mueve `alumnos.inicio` a la fecha de esa venta.
- **Toma el servicio.** Una compra principal, upsell o downsell pasa a ser el `"ventaId"` del alumno.
  - La venta anterior queda en `extra.ventasAnteriores`.
  - Si el alumno estaba de baja o egresado, vuelve a `activo`.
- **Trampa.** Para saber todo lo que compró un alumno, mirá `"ventaId"` más `extra.ventasAnteriores`, o buscá las ventas por contacto. `"ventaId"` solo te da la venta vigente.

### 3.6 Programas y productos

- **Programas** (programas.ts, `ajustes.programas`):
  - **Hackear AI:** incluye `prod_mentoria`, `prod_hackear_ai`, `prod_hackear_it`, `prod_resell`, `prod_upgrade_ai` y `prod_upgrade_mentoria`.
  - **Hackear Biz** (`prod_biz`).
  - **Principals:** incluye Hackear AI, así que da los mismos accesos y bienvenida.
  - **Principals Mastermind.**
  - **Downsell 497.**
  - **Downsell Plus+ 997.**
  - **Hackear IA MID 1.497:** un mes de mentoría.
  - **Extensión de MID.**
- **Tipos de producto.** Son principal, downsell, upsell, evento y suscripción. `prod_upgrade_ai` es upsell. `prod_mastermind` y las cenas son evento.
- **Trampa.** Para "cuántos alumnos de Hackear AI hay", agrupá por programa, no por un producto suelto. Si no, se escapan los upgrades, los resells y Principals.

### 3.7 Baja de la venta

- **Definición.** Una venta queda "de baja" si su estado es `cancelada` o `reembolsada` (contratos-de-baja.ts, esVentaDeBaja).
- **Efectos.**
  - Anula el contrato que no estaba firmado.
  - Saca los accesos si la persona no tiene otra venta activa.
  - El alumno pasa a baja por la regla 3.1, paso 3.

### 3.8 Falta de pago

- **Seguimiento de cobro.** Va en `cuotas."seguimientoCobro"` (jsonb), con `estado` (`contactado`, `no-responde` o `baja`), `nota`, `por` y `en` (cobranza-seguimiento.ts).
- **"Pide la baja".** Aplica cuando la cuota está marcada `baja`, la venta sigue activa y no está pagada entera. Avisa a Servicio, y la pasada horaria saca los accesos (bajas-falta-de-pago.ts).
- **Pasar a Downsell** (baja-a-downsell.ts):
  - la venta pasa a ser el downsell y vale lo que ya se pagó;
  - las cuotas impagas pasan a incobrables;
  - una cuota pagada en parte queda saldada por lo que se pagó;
  - inicio y fin del programa no cambian;
  - queda marcado en `ventas.extra.bajaADownsell`.
- **Reanudar accesos.** Si alguien que estaba afuera paga una cuota atrasada dentro de los 30 días, aparece para devolverle los accesos (reanudar-accesos.ts).

### 3.9 Bonos del alumno

- Las sesiones con mentor que trae el programa se usan dentro de los primeros 3 meses (bonos.ts).

---

## 4. Ventas

- **Estados.** Una venta está `activa`, `cancelada` o `reembolsada` (types.ts).
- **Ventas de un período.** Se toman por `fecha` de la venta y se excluyen sólo las `cancelada` (finanzas.ts, ventasDelMes).
  - Trampa: una reembolsada sigue contando como facturación de su mes. La devolución se resta aparte, en su propia fecha (ver 6.1).
- **Revenue (facturación).** Es la suma de `"precioAcordado"` de las ventas del período, sin las canceladas. No uses el precio de lista (kpis-formulas.ts).
- **Cantidad de ventas (v_n).** Son las ventas del período sin las canceladas y sin las "solo reserva" (angelo.ts, kpis-formulas.ts).
- **Ticket promedio.** Revenue ÷ v_n.
- **Desglose por producto.** Se agrupa por el `tipo` del producto (principal, downsell, upsell…).
- **Cantidad de cuotas de una venta.** Se cuentan sus cuotas sin la de reserva.
- **Tasa de cancelación.** Canceladas ÷ todas las ventas del período (canceladas incluidas).
- **Trampa: plata de venta cancelada.** La plata ya cobrada de una venta cancelada sigue sumando al Cash Collected, porque los pagos no se borran.
- **Venta eliminada.** Desaparece de `ventas`. Queda una copia en `ventas_eliminadas`, que sólo leen los dueños. Si alguien pregunta por una venta que "no está", puede haber sido eliminada (supabase/ventas-eliminadas.sql).
- **Ventas repetidas.** Si hay dos ventas iguales para el mismo contacto y producto en pocos días, la app avisa. No las sumes como dos clientes sin mirar (ventas-repetidas.ts).

### 4.1 Vendedores y closers

- **Quién es vendedor.** Es un miembro de `equipo` activo que tiene `apareceComoVendedor` en true, o, si ese campo está vacío, que tiene rol `closer` o `ceo` (vendedores.ts).
- **Closer de la venta.** Es `ventas."closerId"`.
- **Yari (`sinComision`).** Si cierra Yari, nadie cobra comisión de closer por esa venta.
- **Fecha `hasta` del equipo.** Desde el día siguiente a `equipo.hasta`, esa persona no cobra comisión por lo que entra, aunque sea de ventas suyas.

### 4.2 Setter y referidor

- **Setter de una venta** (setter-agendas.ts). Se busca en este orden:
  1. `ventas."setterId"`;
  2. si no hay, la agenda marcada por el setter (`sesiones."setterId"`): la misma llamada de la venta, o la última agenda que marcó para esa persona dentro de 45 días;
  3. si no, el link de UTM `setter_`.
- **Comisión del setter.** Es `ventas."comisionSetter"` si está cargada; si no, el porcentaje que tenía el setter ese día (comision-setter.ts).
- **Referidor.** Cobra `ajustes.comisionReferidor` sobre el neto.
- **Trampa.** Las comisiones de setter y referidor son informativas. Lo que se les paga se asienta como un gasto, así que no las restes dos veces en el P&L.

### 4.3 Webinar y embudo de la venta

- **A qué webinar se ata una venta** (atar-webinars.ts). Se prueba en este orden:
  1. el proyecto "WEB-dd/mm";
  2. las UTMs del comprador;
  3. la fecha: el último webinar anterior a la venta, hasta 14 días antes, si el embudo es webinar.
- **Embudos.** `emb_webinar`, `emb_vsl_martin`, `emb_setter`, `emb_organico`, `emb_venta_interna`, `emb_referido`, `emb_lanzamiento_interno`, entre otros (embudos.ts).
- **Lanzamiento interno.** La comisión de Agustín cuenta las ventas de este embudo por `siempreEmbudoIds`, aunque no tengan webinar (supabase/lanzamiento-interno-agustin.sql).
- **Trampa.** Hay ventas sin webinar (orgánicas, de setter, referidos). "Ventas del webinar" no es lo mismo que "todas las ventas".

---

## 5. Cuotas, cobros y mora

### 5.1 Estado de una cuota

- **En la base,** `cuotas.estado` es `pendiente`, `pagada` o `cancelada`. Lo que se ve en pantalla es un estado derivado (estado-cuota.ts).
- **Estado derivado.** Se evalúa en este orden:
  1. `cancelada` con `notas` que empiezan con "Incobrable" → **incobrable**; cualquier otra `cancelada` → **cancelada**.
  2. Si lo pagado (suma de `pagos.monto` con ese `"cuotaId"`) es mayor o igual a `monto`, con 0,01 de tolerancia → **cobrada**.
  3. Si está `pendiente` y `vence` ya pasó → **vencida**.
  4. Si tiene algún pago → **en parte**.
  5. Si no → **pendiente**.
- **Trampa.** No confíes sólo en `estado`. Una cuota puede estar `pendiente` con pagos que ya la cubren, o tener un pago parcial. Siempre cruzá con `pagos` por `"cuotaId"`.
- **Incobrable** (cuota-incobrable.ts). Sale de lo que falta cobrar, sale de la mora y no comisiona.
- **"Dar por saldada" o cambio de plan.**
  - El `monto` de la cuota baja a lo que se pagó y el estado pasa a `pagada`.
  - Queda la nota "Quedó en X".
  - La cuota no "perdió" plata: se achicó (cambio-de-plan.ts, plan-de-cuotas.ts).

### 5.2 Mora y por cobrar

- **Cuota vencida (en mora).** Tiene que cumplir todo esto (finanzas.ts, cuotasVencidas):
  - estado `pendiente`;
  - `vence` anterior a hoy;
  - la venta está `activa`;
  - el saldo (monto − pagado) es mayor a 0,01.
- **Días de atraso.** Son los días enteros desde `vence`, redondeados para abajo.
- **Trampa.** Las cuotas de ventas canceladas o reembolsadas no están en mora, aunque digan `pendiente`.
- **Alarma de cobranza.** Los umbrales de 7, 10, 12, 15 y 20 días cuentan **clientes** (ventas distintas), no cuotas (mora-filtros.ts).
- **Tasa de mora.** Vencidas ÷ exigibles × 100. Exigibles son las cuotas con `vence` ya pasado, que no están `cancelada` y cuya venta está activa.
- **Por cobrar.** Es el saldo pendiente de las ventas activas. Es una foto de hoy, no un número de un mes.
- **Quién cobra o comisiona una cuota.** Es `cuotas."closerId"` si está cargado (puede venir heredado), y si no, `ventas."closerId"` (cuotas-closer.ts).

---

## 6. Caja y finanzas

### 6.1 Cash Collected (CC)

- **Definición.** La plata que efectivamente entró en el período (finanzas.ts, acreditacion.ts, devoluciones.ts).
- **Cómo se calcula.** CC = suma de `pagos.monto` del período − devoluciones confirmadas del período.
  - Los pagos se toman por fecha de **acreditación**.
  - Las devoluciones se toman por `devoluciones.fecha`, y sólo las que tienen estado `confirmada`. Si el estado está vacío, cuenta como confirmada.
- **Acreditación.** Algunas pasarelas retienen la plata. `procesadores."diasDeRetencion"` aplica desde `"retencionDesde"` (Hotmart: 15 días). Un pago con esa retención cuenta en la fecha del pago más esos días.
  - Trampa: un cobro de Hotmart de fin de mes cae en el CC del mes siguiente.
- **Cuenta todos los pagos,** sin importar el estado de la venta. Pagos de canceladas y reembolsadas incluidos.
- **Comprobante rechazado.** Si `"chequeoFinanzas"` o `"chequeoDirector"` del pago es `rechazado`, no comisiona al closer, pero sigue sumando al CC (control-cobros.ts).
- **Fees del procesador.** Suma de `pagos."feeMonto"`.
- **Tasa de cobro.** CC ÷ Revenue del mismo período.
- **Devolución propuesta.** No cuenta hasta que se confirma (reembolsos.ts).

### 6.2 Estado de resultados (P&L)

- **Dos columnas.** El P&L se arma sobre CC (lo cobrado) y sobre Revenue (lo facturado) (finanzas.ts, estadoResultados.ts).
- **Directos.**
  - Comisión del closer: el neto de cada pago (`monto` − `"feeMonto"`) por el porcentaje del closer vigente **el día del pago**.
  - Comisión del director.
  - Lo que se asienta como gasto "Comisiones Director de Ventas".
  - Fees.
  - Otros directos: gastos del grupo `directo`, sin los que tienen `extra.pagoDeEquipo`, para no contar dos veces lo del equipo.
- **Cascada.**
  - Bruto CC = CC − directos.
  - Operativo CC = bruto − gastos del grupo `operativo`.
  - Neto CC = operativo − honorarios del CEO (grupo `dueno`).
  - Del lado del Revenue: neto Rev = Revenue − devoluciones − los mismos costos.
- **Fuera del P&L.** Los grupos `retiro` y `caja` (retiros de socios, movimientos de caja) no son gasto.
- **Fecha del gasto.** `gastos.fecha` es el mes al que corresponde (devengado) y es lo que usa el P&L. `gastos."fechaPago"` es el día en que salió la plata y es lo que usa la caja.
  - Trampa: un gasto de octubre pagado en noviembre va al P&L de octubre y a la caja de noviembre.
- **Moneda del gasto.** Se guarda en dólares. El monto original va en `extra.montoOriginal`, junto con la moneda y el tipo de cambio (gastos.ts).
- **Inversión en publicidad.** Gastos con `categoria` Meta Ads, Google Ads o TikTok Ads.
- **Métricas de publicidad.**
  - ROAS CC = CC ÷ inversión.
  - ROAS Rev = Revenue ÷ inversión.
  - CAC = inversión ÷ v_n.
  - ROI CC = (CC − fees − comisiones − inversión) ÷ inversión.
- **Comisiones sobre el resultado** (comisiones.ts).
  - Growth = máximo(operativo CC, 0) × su % × la parte del revenue que no está marcada `excluidoMarketing`.
  - Socio = máximo(operativo CC, 0) × su %.
  - Si el operativo da negativo, no cobran nada; no se descuenta.
- **Devolución.** Revierte exactamente lo que se había comisionado, salvo que tenga `"noDescontarAlCloser"` (devoluciones.ts).
- **Interruptor del cierre del día.** Si está prendido, el closer no cobra comisión por los días en que tuvo strike (ver 9.4) (cierre-del-dia.ts).

### 6.3 Caja, arqueo y saldos

- **Caja esperada de una cuenta** (caja.ts, arqueo.ts). Arranca del último arqueo, suma lo cobrado y resta, en el orden en que pasa la plata:
  - devoluciones;
  - fees;
  - gastos pagados (por `"fechaPago"`);
  - pagos al equipo, cuando efectivamente salieron;
  - retiros.
- **Lo que se le debe al equipo y no se pagó** no resta de la caja.
- **El arqueo esperado se recalcula siempre en vivo.** No hay un número guardado que leer.
- **Traspasos entre cuentas propias** (`traspasos`) no son ingreso ni gasto. La plata "en camino" (salió de una cuenta y no llegó a la otra) se resta hasta que llega (traspasos.ts).
- **Cobros sin venta.** Movimientos con estado `pendiente` están en la cuenta del banco o la pasarela, pero no en el CC hasta que se concilian (ver 7).
- **dLocal.** Desde el arqueo del 22/11, su plata vive adentro de "Financiera ARS Juan" (lo cobrado en pesos) y "Financiera USD Juan" (el resto). No la sumes como una cuenta aparte (cuenta-unificada.ts).
- **Tope de la Financiera.** Entre Financiera ARS, Financiera USD y dLocal no tiene que haber más de 50.000 USD. La app avisa en ámbar al acercarse y en rojo al pasarse (tope-cuentas.ts).
- **Meses de vida.** Caja ÷ promedio de (operativo + dueño) de los últimos 3 meses **cerrados**. La meta es 6 (caja.ts).
- **Flujo de fondos proyectado** (flujo-fondos.ts).
  - Cuentas disponibles: `proc_mercury`, `proc_bofa`, `proc_relay`, `proc_stripe`, `proc_whop` y `proc_hotmart`.
  - Entradas: cuotas por `vence`, menos el fee promedio.
  - Salidas: los gastos del último mes, replicados; la publicidad, al ritmo de los últimos 7 días.
  - Es una proyección: no la mezcles con lo real.

### 6.4 Cierre del mes y End of Day de Finanzas

- **Cierre del mes.** Son pasos para seguir, no calcula nada nuevo (cierre-mes.ts).
- **Mes cerrado.** Un mes está cerrado si su liquidación está cerrada: hay gastos con `extra.liquidacionId = 'liq_AAAA-MM'` (mes-cerrado.ts).
- **EOD de Finanzas.** Va en `chequeos_finanzas`, con claves `eod|aaaa-mm-dd|tarea` y respuestas `hecho`, `no-llegue` o `no-hacia-falta` (eod-finanzas.ts, supabase/chequeos-finanzas.sql).
- **Salud de la carga.** El Panel avisa si hace días que no se carga una venta no cancelada, o si hay cobros de pasarela sin asignar a una cuota pasados unos días (salud-carga.ts).

---

## 7. Conciliación, pasarelas y disputas

- **Un cobro de pasarela no es plata hasta que se imputa a una cuota** (conciliacion.ts).
  - `movimientos.estado` puede ser `pendiente`, `conciliado` o `ignorado`; `ignorado` exige `"motivo"` (motivos.ts).
  - El `pago` nace cuando un movimiento se asigna a una cuota. Por eso CC sale de `pagos`, no de `movimientos`.
- **Pendientes de conciliar por mes.** Son los movimientos `pendiente`, agrupados por mes (pendientes-conciliar.ts).
- **Cobro en la pasarela equivocada.** Un pago puede estar registrado en una cuenta que no es donde entró. La app lo marca para corregirlo; no cambia el CC total (pasarela-equivocada.ts).
- **Control de cobros.** `pagos."chequeoDirector"` y `pagos."chequeoFinanzas"` pueden estar `chequeado` o `rechazado`. Con uno solo alcanza. No cambia los números, salvo la comisión del closer cuando está rechazado (control-cobros.ts).
- **Disputas.** Un pago puede estar `en-disputa`, `ganada` o `perdida`. Una disputa ganada no suma al P&L como plata nueva: la plata ya estaba (disputas.ts).
- **Depósito duplicado.** Un mismo depósito puede aparecer como cobro de Mercury y como traspaso detectado. Es una sola decisión: o es cobro o es traspaso, nunca los dos (traspasos.ts).

---

## 8. Comisiones y liquidación

- **Porcentajes del equipo.** Están en `equipo`: `comisionRate` (general), `comisionServicios` (por servicio) y `comisionHistorial` (tramos con `desde`/`hasta`, general, servicios y escalas) (comision.ts).
- **Qué porcentaje vale.** El del tramo vigente el **día del pago**, no el del día de la venta.
  - Trampa: un cambio de porcentaje en noviembre no toca lo cobrado en octubre.
- **Reglas con historia.** Una regla que ya valió nunca se pisa. Un cambio crea una versión nueva, con `desde`/`hasta` y `versionDe` apuntando a la anterior. Para un mes viejo, usá la versión vigente en ese mes (versiones-regla.ts, reglas.ts).
- **Base de medición de una regla.** Puede ser:
  - `cash`, `cash-neto`, `facturado` o `profit`;
  - `ventas`, `llamadas` o `llamadas-hechas`;
  - `resells`;
  - `manual`.

  Cada persona cobra sobre una base distinta. No asumas que todo es sobre el cash (reglas.ts).
- **Tramos que acumulan (`acumulaDesde`).** Por ejemplo, Lili cobra por tramos de 15 resells, y lo que sobra de un mes pasa al siguiente (resells-agendados.ts).
- **Resells agendados del mes.** Son las filas de `resells` no canceladas, contadas por el día de `fechaHora` (la llamada), no por `agendadoEn`. Una reprogramación cuenta una sola vez (resells-agendados.ts).
- **Escala de resell por % de cierre** (escala-cierre.ts).
  - % de cierre = cierres de resell ÷ llamadas de resell hechas.
  - Un cierre es una venta atada a una llamada de resell, o con una llamada de resell en los 60 días anteriores, o de un servicio de resell.
  - Las llamadas hechas no incluyen las canceladas, los "No se presentó" ni los testimonios con "Se reagenda".
  - Escala por defecto: menos de 25% → 5%; de 25 a 30% → 10%; más de 30% → 12%.
  - Sin llamadas, vale el % base.
- **Liquidación.**
  - Tiene un corte.
  - `porFuera`: julio a septiembre se pagaron con la planilla de Angelo y quedaron registrados como pagados por fuera.
  - Al cerrarse, el `resultado` queda congelado. Para un mes cerrado, el número válido es el congelado, no un recálculo (liquidacion; supabase/downsells-y-cortes.sql).
- **Quién la ve.** `honorarios` y `liquidaciones` sólo los leen los dueños. Para otros, RLS devuelve vacío: decí que no tienen acceso, no que no hay liquidación (honorarios.ts, permisos.ts).
- **"Marcar como pagado".** Registra de qué cuenta salió el pago al equipo, y desde ahí resta de la caja.

---

## 9. Llamadas, agenda y CRM

### 9.1 Estados

- **`sesiones.estado`** puede ser `agendada`, `hecha`, `no-show` o `cancelada`. Lo mueve el Estado de Llamada que carga el closer (crm.ts, estados.ts).
- **Estado de Llamada (`"estadoLlamada"`)** (opciones en `ajustes.crm`). Cada opción pone la sesión en un estado:
  - **compra** (cuenta como hecha): Compra Full, Compra Cuotas, Reserva, Compra Downsell;
  - **hecha:** Seguimiento de Pago, Nutrición, Califica Downsell, Llamada Interrumpida;
  - **no-show:** Dejó de Contestar, Inasistió;
  - **Reagendó:** no mueve la agenda;
  - **perdida:** Lead descartado, NO Calificado;
  - **Devolución;**
  - **automáticas:** 2da Agenda y Canceló.
- **Pre-call (`"estadoPreCall"`).** Confirmado, Reagendó, Reagendar, Sin Respuesta, etc.
- **`"followUp"` de la llamada.** Es el recontacto después de un no-show. Si está vacío, es "Sin recontactar".
- **Desenlace en pantalla.** Puede ser Con cierre, Sin cierre, No se presentó, Reprogramó, Cancelada, Sin cargar o Por venir (estados.ts).
- **Llamadas importadas** (`origen = 'airtable'`). Nunca quedan como pendientes de cargar.

### 9.2 Clase de llamada

- **Clases** (clase-de-llamada.ts, llamadas-de-venta.ts):
  - **1 a 1:** tiene "1 a 1" en el tipo o el título. Se excluye de los KPIs y de las listas de closers.
  - **resell:** auditor, resell, próximos pasos o testimonio en el tipo, o `utm_source` resell.
  - **testimonio.**
  - **venta:** todo lo demás.
- **Trampa.** Contar todas las sesiones como "llamadas de venta" mete 1 a 1 y resells.

### 9.3 KPIs de llamadas

- **Agendas nuevas (ag_nuevas).** Sesiones sin 1 a 1, contadas por `"creadoEn"` en el período. Incluyen resells (kpis-formulas.ts).
- **Hechas, no-show y canceladas.** Se cuentan por `inicia` en el período, no por la fecha en que se agendaron.
- **Show.** Hechas ÷ (hechas + no-show).
- **Agenda calificada.** Invierte 1.000 USD o más, habla inglés conversacional y tiene carrera (calificacion.ts).
- **Rendimiento del closer** (mi-panel.ts, rendimientoDe).
  - Agendas: sin canceladas ni reprogramadas.
  - Show-ups: Con cierre, Sin cierre o hecha.
  - % de cierre = ventas ÷ show-ups.
  - % de show = show-ups ÷ las que ya pasaron.
- **Llamadas de un closer.** Son las que tienen `anfitrion` igual al nombre del closer en `equipo`, comparando las dos primeras palabras (cuenta-closer.ts).
  - Trampa: un closer con permiso "sólo lo suyo" ve sólo sus llamadas. Si pide "todas", RLS le da las suyas.
- **Momento.** Una agenda puede ser de antes del webinar o del webinar mismo (momento-webinar.ts).

### 9.4 EOD del closer y strikes

- **EOD del closer.** Es cargar el Estado de Llamada de las llamadas del día. Una compra exige la venta cargada, o marcar que la cargó otro (`ventaPorOtro`) (eod.ts).
- **Strike.** El `"estadoLlamadaEn"` no es del mismo día de la llamada (cierre-del-dia.ts).

### 9.5 Leads y pipeline

- **Etapas.** Cada etapa tiene `probabilidad`, `esGanada` y `esPerdida` (metricas.ts, etapas-auto.ts).
- **Pipeline.**
  - Pipeline abierto: lo que no está ganado ni perdido.
  - Pipeline ponderado: lo abierto por la probabilidad de su etapa.
  - Tasa de cierre del pipeline: ganados ÷ (ganados + perdidos).
- **Personas.** `contactos` con `"creadoEn"` en el período.
- **Leads nuevos.** `leads."creadoEn"` en el período.
- **Trampa.** Personas y leads no son lo mismo: un contacto puede tener varios leads.
- **Fuente.** YouTube y otras fuentes llegan escritas de varias formas. La app las traduce desde las UTMs a una sola. Agrupá por esa fuente traducida, no por el texto crudo de `utm_source` (utm-estandar.ts).

---

## 10. KPIs y webinars

- **Fórmulas centralizadas.** Las tarjetas del Dashboard salen de kpis-formulas.ts y kpis.ts. Si te preguntan por una métrica del Dashboard, usá exactamente las definiciones de las secciones 4, 6 y 9.
- **Ventas del webinar.** Tienen `"webinarId"` cargado y no están canceladas. Las "solo reserva" se incluyen acá (webinar.ts).
- **Facturado y cobrado del webinar.**
  - Facturado: la suma de `"precioAcordado"` de esas ventas.
  - Cobrado: los pagos − devoluciones de esas ventas, **de cualquier fecha**. Por eso no coincide con el CC del mes.
- **Inversión total del webinar.** Inversión + `inversionDmAds` + `costoWhatsappApi`. Gana lo cargado a mano; si no hay, se usa lo que vino de Meta o de WhatsApp.
- **Llamadas del webinar.** `llamadasVivo` + `llamadasPosterior`.
- **Tasa de cierre del webinar.** Ventas ÷ llamadas.
- **Ratios del embudo.**
  - Grupo de WhatsApp ÷ formularios.
  - Asistentes ÷ grupo de WhatsApp. Asistentes es el pico de asistencia, no el total de entradas.
- **ROAS del webinar.** Cobrado o facturado ÷ inversión total.
- **Totales entre webinars.** Se suman los números y se recalcula el ratio. Nunca promedies porcentajes. ROAS y CAC se calculan sólo sobre los webinars que tuvieron pauta (webinar.ts, vias-webinar.ts).
- **Vías del webinar.** Webinar, lanzamiento y otras vías se distinguen por la vía de cada agenda (`clase0_webinar_aaaammdd`, etc.) (vias-webinar.ts).

---

## 11. Servicio y testimonios

- **Mi panel de servicio** (panel-servicio.ts). Te dice a quién contactar:
  - nuevos (día 1);
  - semanal (día 7);
  - de ahí en adelante, cada 20 días;
  - contrato por vencer (30 días antes);
  - resell sin cerrar después de 7 días;
  - testimonios pendientes;
  - contratos sin firmar después de 3 días.
- **Próximo contacto** (seguimiento.ts, proximoContactoDe). Sale de la cadencia. Nunca cae antes de que arranque el programa ni dentro de una pausa: saltea las pausas que vienen.
- **Estados del testimonio** (testimonios-panel.ts).
  - con link;
  - sin link;
  - agendado;
  - por agendar;
  - no quiere;
  - no se concretó;
  - de baja: sin agendar y con el alumno de baja, que en pantalla es "No se grabó, está dado de baja".
- **Resell resuelto** (resell-estado.ts). Un resell está resuelto cuando su desenlace es uno de estos: renueva, no renueva, upgrade a Hackear IA, no quiere renovar, outboarding, garantía extendida, alumno vigente o no se presentó. Lo demás es "por cerrar".
- **Resells (tabla).** Los leen Alumnos y Ventas. El vínculo con el alumno se guarda en la fila (resells.ts).
- **Etapas de servicio.** Están en `etapas_servicio`. El Follow Up del alumno vive en `seguimiento_alumnos."followUp"`, no en `alumnos`.

---

## 12. Permisos

- **Áreas** (permisos.ts): panel, leads, crm, ventas, clientes, webinars, marketing, alumnos, finanzas, cash, ajustes y liquidación.
- **Tipos de cuenta por defecto** (`tipos_cuenta`):
  - **dueño:** todo.
  - **equipo:** todo menos liquidación.
  - **director:** ve el panel; edita leads, CRM y ventas; ve webinars.
  - **closer:** "sólo lo suyo"; edita CRM y ventas.
  - **setter:** edita leads; ve el CRM.
  - **admin:** panel, ventas y finanzas.
  - **marketing:** panel; ve leads y CRM; webinars y marketing.
  - **customer_success:** edita alumnos; ve clientes.
- **Extras por persona.** `usuarios_permitidos."areasExtra"` suma áreas sin cambiar el tipo. `veTodosLosLeads` deja que un closer vea los leads y llamadas de todos.
- **Qué tablas lee cada área:**
  - `sesiones`: crm, leads, webinars, marketing o ventas.
  - `ventas`, `cuotas`, `pagos` y `devoluciones`: ventas o cash.
  - `alumnos`, `reportes`, `seguimiento_alumnos`, `testimonios` y `revisiones_cv`: alumnos.
  - `resells`: alumnos o ventas.
  - `gastos`, `movimientos`, `arqueos`, `traspasos` y `gastos_recurrentes`: finanzas.
  - `honorarios`, `liquidaciones`, `usuarios_permitidos` y `ventas_eliminadas`: sólo dueños.
- **Trampa.** Si alguien sin finanzas pregunta "cuánto gastamos", la consulta vuelve vacía. Decile que no tiene acceso a esa información; no le digas que el gasto es 0. Tampoco intentes rodearlo armando el número desde otras tablas.

---

## 13. Trampas frecuentes (resumen)

1. Para contar activos, aplicá la situación del alumno (3.1); `alumnos.estado` solo no alcanza.
2. Las ventas "solo reserva" no cuentan como ventas, pero su plata sí cuenta en Revenue y CC.
3. Una reembolsada sigue en Revenue y la devolución se resta en su propia fecha. Una cancelada sale del Revenue, pero lo que ya se cobró sigue en el CC.
4. El CC va por fecha de acreditación (Hotmart +15 días) y sale de `pagos`, no de `movimientos`.
5. El estado de una cuota se calcula contra la suma de sus pagos; `cuotas.estado` solo no alcanza.
6. Mora y por cobrar sólo cuentan ventas activas, y la alarma de cobranza cuenta clientes, no cuotas.
7. El gasto va al P&L por `fecha` y a la caja por `"fechaPago"`.
8. El porcentaje de comisión es el del día del pago. Las reglas tienen versiones; un mes cerrado usa lo congelado.
9. Las sesiones de 1 a 1 se excluyen de los KPIs de llamadas. Las agendas se cuentan por `"creadoEn"` y las hechas por `inicia`.
10. Entre webinars se suman los números y se recalcula el ratio; los porcentajes no se promedian.
11. Las fechas son de Argentina (UTC-3): filtrá con `-03:00` y nunca cortes la fecha UTC.
12. Vacío no es cero: si RLS devuelve vacío, la persona no tiene acceso a esos datos.
13. Montos siempre en USD. Los campos en pesos o en moneda local son de referencia.
14. Nunca leas ni repitas tokens de `ajustes` ni datos de contacto (mails, teléfonos) en tus respuestas en Slack, salvo que la persona los esté pidiendo para su trabajo y tenga acceso.
