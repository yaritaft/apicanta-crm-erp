/* Follow ups inventados para ver y estresar la pantalla en desarrollo (?demo=40). Ningún dato es real. */

import type { DatosDemo } from "./cliente";
import { DIA, planNuevo, type Plan, type Toque } from "./calculo";
import { CRITERIO } from "./criterio";

const NOMBRES = ["Lucía Ferrari", "Andrés Molina", "Camila Rojas", "Diego Paredes", "Sofía Benítez", "Marcos Iturralde", "Valeria Quispe", "Joaquín Herrera", "Martina Sosa", "Hernán Villalba", "María de los Ángeles Fernández Etcheverría", "Tomás"];
const CLOSERS = ["Closer Uno", "Closer Dos", "Closer Tres"];
const ESTADOS: [string, string][] = [["Seguimiento Nutrición", "SIN CONFIANZA"], ["Seguimiento de Pago", "DINERO / ESCASEZ"], ["Reserva", ""], ["Seguimiento Nutrición", "ESPOSA / NO DECIDE EL"], ["Dejó de Contestar", ""], ["Llamada Interrumpida", ""]];
const CONTEXTOS = [
  { ancla: "Mudarse cerca de su hermana y ver crecer a sus sobrinos.", dolor: "Hace dos años que manda CVs y no pasa del primer filtro.", deseo: "Un trabajo remoto para mudarse cerca de su hermana.", freno: "No está seguro de que su inglés alcance.", frase: "me da bronca porque sé que puedo, pero en la entrevista me trabo", minuto: "14:32", decide: "", pactado: "Mirar el caso que le mandaste y escribir el jueves.", programa: "Hackear IT, en dos pagos" },
  { dolor: "Cobra en pesos y no le alcanza para ahorrar.", deseo: "Pasar a cobrar en dólares este año.", freno: "Le falta la mitad del primer pago.", frase: "si tuviera la tarjeta habilitada lo pago ahora mismo", minuto: "41:08", decide: "", pactado: "Hablar con el banco el lunes.", programa: "Hackear IT, contado con tarjeta" },
];

export function followUpsDemo(n: number, ahora = Date.now()): { planes: Plan[]; toques: Toque[]; demo: Map<string, DatosDemo> } {
  const planes: Plan[] = [], toques: Toque[] = [], demo = new Map<string, DatosDemo>();
  for (let i = 0; i < n; i++) {
    const id = `demo-${i + 1}`, [estadoLlamada, objecion] = ESTADOS[i % ESTADOS.length], nombre = NOMBRES[i % NOMBRES.length];
    const inicia = new Date(ahora - ((i * 7) % 11) * DIA - (i % 5) * 3_600_000 - 3 * 3_600_000).toISOString();
    const { plan, toques: ts } = planNuevo(CRITERIO, { id, inicia, anfitrion: CLOSERS[i % 3], estadoLlamada, objecion }, nombre, Date.parse(inicia) + 3_600_000);
    const escrito = i % 4 !== 3;
    planes.push({
      ...plan, pedido: escrito ? null : "escribir", escritoCon: escrito ? "llamada" : null, contexto: escrito ? CONTEXTOS[i % 2] : {}, enCalendario: i % 5 === 0,
      ...(i % 13 === 12 ? { estado: "cerrado" as const, motivo: "Compró" } : {}), ...(i % 17 === 16 ? { error: "sin respuesta", intentos: 3, pedido: "escribir" as const } : {}),
    });
    ts.forEach((t, j) => {
      const hecho = Date.parse(t.venceEn) < ahora - ((i % 3) + 1) * DIA;
      toques.push({
        ...t, ...(escrito ? { porque: "Retoma lo que contó de la entrevista, que es lo que más le pesa.", mensajeOriginal: t.mensaje } : {}),
        ...(hecho ? { estado: "hecho" as const, hechoEn: t.venceEn, ...(i % 4 === 1 && j === 0 ? { respondio: true, respuesta: "Sí, sigo interesada. Dame unos días que cobro." } : {}) } : {}),
      });
    });
    demo.set(id, { telefono: i % 9 === 8 ? "" : `+54911555${String(1000 + i).padStart(5, "0")}`, pais: "Argentina", grabacion: i % 3 ? "https://example.com/grabacion" : "", estadoLlamada });
  }
  return { planes, toques, demo };
}
