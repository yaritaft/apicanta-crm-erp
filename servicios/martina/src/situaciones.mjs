/* La situación de cada alumno con LA regla de la app (src/lib/situacion-alumno.ts + reservas.ts + contratos-de-baja.ts),
   portada tal cual para que Julieta dé el mismo número que las pantallas. Si la regla cambia allá, cambiarla acá también.
   Lee todo (paginando de a 1000) con la sesión de quien pregunta: si no tiene permiso, la base le esconde lo que no ve. */

const sinTildes = (x) => String(x ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
export const terminoElServicio = (fu) => { const f = sinTildes(fu); return f.startsWith("outboarding") || f.startsWith("outbording"); };
export const followUpDeReserva = (fu) => sinTildes(fu).startsWith("reserva");
export const esVentaDeBaja = (estado) => estado === "cancelada" || estado === "reembolsada";

export function reservaSinCompletar(cuotas, precio) {
  const reservas = cuotas.filter((c) => c.esReserva);
  if (!reservas.some((c) => c.estado === "pagada")) return false;
  if (cuotas.some((c) => !c.esReserva && c.estado === "pagada")) return false;
  const pagado = reservas.filter((c) => c.estado === "pagada").reduce((a, c) => a + (Number(c.monto) || 0), 0);
  if (precio && precio > 0 && pagado >= precio - 0.009) return false;
  return true;
}

const esIncobrable = (c) => c.estado === "cancelada" && String(c.notas ?? "").startsWith("Incobrable");

/** Sólo pagó la reserva y todo lo que faltaba quedó cancelado como incobrable: la compra está cerrada, es baja
 *  (reservas.ts → reservaCerradaPorIncobrable). */
export function reservaCerradaPorIncobrable(cuotas) {
  if (!reservaSinCompletar(cuotas)) return false;
  const faltan = cuotas.filter((c) => !c.esReserva && c.estado !== "pagada");
  return faltan.some(esIncobrable) && faltan.every((c) => c.estado === "cancelada");
}

export function situacionDelAlumno({ estado, followUp, enReserva, ventaDeBaja, reservaIncobrable = false }) {
  if (terminoElServicio(followUp)) return "baja";
  if (estado !== "activo") {
    const e = sinTildes(estado);
    if (e === "pausado") return "pausado";
    if (e === "graduado" || e === "egresado") return "egresado";
    if (e === "equipo") return "equipo";
    return "baja";
  }
  if (ventaDeBaja || reservaIncobrable) return "baja";
  if (enReserva) return "reserva";
  return "activo";
}

async function todo(yo, tabla, select) {
  const filas = [];
  for (let desde = 0; desde < 50_000; desde += 1000) {
    const r = await yo.pedir(tabla, { query: `select=${select}&order=id&limit=1000&offset=${desde}` });
    if (!r.ok) throw Object.assign(new Error(`no pude leer ${tabla} (HTTP ${r.status})`), { status: r.status });
    filas.push(...(r.datos ?? []));
    if ((r.datos ?? []).length < 1000) break;
  }
  return filas;
}

/** Cuántos alumnos hay en cada situación y, si se pide, quiénes están en una. */
export async function alumnosPorSituacion(yo, { situacion, buscar } = {}) {
  const [alumnos, seguimientos, ventas, cuotas, productos] = await Promise.all([
    todo(yo, "alumnos", "id,nombre,estado,ventaId,plan,cohorte"),
    todo(yo, "seguimiento_alumnos", "alumnoId,followUp"),
    todo(yo, "ventas", "id,estado,productoId"),
    todo(yo, "cuotas", "id,ventaId,monto,esReserva,estado,notas"),
    todo(yo, "productos", "id,precioLista"),
  ]);
  const followUp = new Map(seguimientos.map((s) => [s.alumnoId, s.followUp]));
  const venta = new Map(ventas.map((v) => [v.id, v]));
  const lista = new Map(productos.map((p) => [p.id, Number(p.precioLista) || 0]));
  const porVenta = new Map();
  for (const c of cuotas) { const l = porVenta.get(c.ventaId); if (l) l.push(c); else porVenta.set(c.ventaId, [c]); }
  const cuenta = { activo: 0, reserva: 0, pausado: 0, egresado: 0, baja: 0, equipo: 0 };
  const elegidos = [];
  const b = sinTildes(buscar);
  for (const a of alumnos) {
    const fu = followUp.get(a.id);
    const v = a.ventaId ? venta.get(a.ventaId) : null;
    const precio = v?.productoId ? lista.get(v.productoId) || null : null;
    const suyas = (a.ventaId && porVenta.get(a.ventaId)) || [];
    const s = situacionDelAlumno({ estado: a.estado, followUp: fu, ventaDeBaja: Boolean(v && esVentaDeBaja(v.estado)),
      enReserva: followUpDeReserva(fu) || reservaSinCompletar(suyas, precio), reservaIncobrable: reservaCerradaPorIncobrable(suyas) });
    cuenta[s]++;
    if (situacion && s === situacion && (!b || sinTildes(`${a.nombre} ${a.plan} ${a.cohorte}`).includes(b))) elegidos.push({ nombre: a.nombre, plan: a.plan, cohorte: a.cohorte, followUp: fu ?? null });
  }
  return { total: alumnos.length, porSituacion: cuenta, ...(situacion ? { [situacion]: elegidos.slice(0, 50), cuantosListados: Math.min(50, elegidos.length), cuantosHay: elegidos.length } : {}) };
}
