import { personaDe } from "./persona";
import { buscarPersonas } from "./texto-parecido";
import type { EstadoApp, ID } from "./types";

/* ==================================================================
   «Busqué a un alumno en el CRM y no me aparece nada» (Dante, 21/10).

   El CRM sólo lista llamadas. Pedro Salgado tenía una venta (un upgrade) pero
   ninguna llamada en el período: la búsqueda quedaba en 0 sin decir que la
   persona existe. Esto busca a quien coincide con lo escrito entre las
   personas, las ventas y los alumnos (lo que la cuenta ve) y dice qué tiene
   cada uno, para ofrecer abrir su ficha. Si nadie se llama así, los más
   parecidos (lib/texto-parecido.ts: Mariano, 30/11, «solomon» por Salomon).
   ================================================================== */

export interface PersonaHallada {
  id: ID; nombre: string; detalle: string;
  email: string;
  /* Quién lleva a la persona (la venta, la llamada o el lead), para saber con quién hablar. */
  closer: string;
  /* Nadie se llama así tal cual: es de los más parecidos. */
  parecida: boolean;
}

type Datos = Pick<EstadoApp, "contactos" | "leads" | "ventas" | "alumnos" | "sesiones" | "pagos" | "cuotas" | "resells"> & Partial<Pick<EstadoApp, "equipo">>;

/** `salvo`: las personas que ya están a la vista (por la clave de su contacto, su lead o su venta). */
export function personasQueCoinciden(e: Datos, texto: string, max = 4, salvo?: ReadonlySet<ID>): PersonaHallada[] {
  if (texto.trim().length < 3) return [];
  const candidatas = [
    ...e.ventas.map((v) => ({ id: v.contactoId ?? v.id, textos: [v.contactoNombre] })),
    ...e.alumnos.map((a) => ({ id: a.id, textos: [a.nombre, a.email] })),
    ...e.leads.map((l) => ({ id: l.id, textos: [l.nombre, l.email, l.telefono] })),
    ...e.contactos.map((c) => ({ id: c.id, textos: [c.nombre, c.email, c.telefono] })),
  ];
  const { filas, parecidos } = buscarPersonas(candidatas, texto, (x) => x.textos, (x) => x.textos.slice(0, 2));

  const vistas = new Set<ID>();
  const out: PersonaHallada[] = [];
  for (const { id } of filas) {
    if (salvo?.has(id)) continue;
    const p = personaDe(e as EstadoApp, id);
    if (!p || vistas.has(p.clave)) continue;
    vistas.add(p.clave);
    if (salvo && (salvo.has(p.clave) || (p.contacto && salvo.has(p.contacto.id)) || p.leads.some((l) => salvo.has(l.id)))) continue;
    const partes = [
      p.ventas.length ? `${p.ventas.length} ${p.ventas.length === 1 ? "venta" : "ventas"}` : "",
      p.alumnos.length ? "alumno" : "",
      p.sesiones.length ? `${p.sesiones.length} ${p.sesiones.length === 1 ? "llamada" : "llamadas"}` : "sin llamadas",
    ].filter(Boolean);
    const closerId = p.ventas.find((v) => v.closerId)?.closerId;
    out.push({
      id: p.clave, nombre: p.nombre, detalle: partes.join(" · "), email: p.email ?? "", parecida: parecidos,
      closer: e.equipo?.find((m) => m.id === closerId)?.nombre || p.sesiones.find((s) => s.anfitrion)?.anfitrion || p.leads.find((l) => l.responsable)?.responsable || "",
    });
    if (out.length >= max) break;
  }
  return out;
}
