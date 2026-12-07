/* Datos inventados para estresar la hoja del QC (sólo en desarrollo: /qc-llamadas?demo=2000). Determinístico: misma semilla,
   mismos datos, para comparar capturas. Incluye los casos feos: nombres larguísimos, closers con 1 llamada, etapas sin nota,
   llamadas sin objeciones, omitidas y con error. */
import { CATEGORIAS_OBJECION, ETAPAS_QC, PUNTOS_CHECKLIST, RESULTADOS_QC, COLUMNA_NOTA, type InformeQc, type QcLlamada } from "./prompt";

function azar(semilla: number) {
  let s = semilla >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

const CLOSERS = ["Mariano Arias", "Dante Barbieri", "Valentín Abadía", "Kevin", "Bartolomé Fernández de la Cruz Montenegro", "Sofía", "Juan", "Lucía Paz", "Tomás Etchegaray", "Agus", "Nahuel Rodríguez", "Closer Nuevo Con 1 llamada"];
const NOMBRES = ["Daniel Melgarejo", "Klever", "María José Fernández Rodríguez de los Santos Albarracín", "Ana", "Pedro Gómez", "Jair Lenin Lucas Benavides", "Lu", "Carlos Alberto Ñúñez", "Rocío Díaz", "Esteban"];
const CITAS = [
  "No tengo la plata ahora, cobro el 10", "Lo tengo que hablar con mi esposa", "¿Y si no consigo trabajo en 90 días?", "Mi inglés es muy básico todavía",
  "Vi otros cursos más baratos en Udemy", "Ahora no es el momento, estoy con mucho laburo", "No sé si esto es para mí, la verdad es que tengo dudas porque ya me pasó con otro curso que pagué y no me sirvió para nada",
  "Prefiero esperar a fin de año", "¿Esto no es una estafa?", "Necesito pensarlo",
];

/* Un informe largo inventado con la forma del de verdad (títulos, tablas, listas): para probar el panel sin datos reales. */
function largoDemo(q: QcLlamada): string {
  const filas = ETAPAS_QC.map((e) => `| ${e.titulo} | ${(q[COLUMNA_NOTA[e.id]] as number | null) ?? "N/A"}/10 | «Contame un poco más de cómo venís con eso, que me interesa entender bien el contexto antes de seguir» [0${e.id.length}:1${e.id.length}] |`).join("\n");
  return `## PARTE 1 — Notas del prospecto
- Situación laboral: desarrollador junior en una empresa local.
- Ingreso actual: 700 dólares por mes.

## PARTE 2 — Control de calidad

# ${q.closer}
### Informe de control de calidad
**${q.prospecto} · ${q.fecha?.slice(0, 10)}**
Duración: ${q.duracionMin} min · Resultado: ${q.resultadoSugerido}
**¿Se presentó la mentoría y el precio?** Sí

**Seguimiento del informe anterior**

| Prioridad anterior | ¿La ejecutó? | Evidencia |
|---|---|---|
| Pedir la decisión y callarse | Parcial | «¿Arrancamos?» [41:10] |
| Aislar antes de responder | No ejecutada | Sin evidencia en la transcripción |

**Etapas (contra el guion de Apicanta)**

| Etapa | Nota | Evidencia (cita del closer) |
|---|---|---|
${filas}

**Lo que tenía que decir**
- **Meta y brecha [08:30]:** la meta la puso el closer → «¿Cuánto querés estar cobrando en seis meses, en número?»
- **Inversión y pedido [41:10]:** después del precio siguió hablando → «Con todo lo que me contaste, ¿arrancamos hoy?»

---

## Nota general de la llamada: ${q.notaGeneral ?? "—"}/10
Una llamada correcta en la primera mitad que se cae en el cierre: no pidió la decisión y no dejó próximo paso con fecha.

**Top 3 prioridades para la próxima llamada**
1. **Pedir la decisión** — en el 41:10, decir la frase y callarse.
2. **Meta en número** — en el 08:30, que el número lo diga el prospecto.
3. **Aislar la objeción** — en el 44:02, «además de eso, ¿hay algo más?».`;
}

export function qcDemo(n: number, semilla = 7): { lista: QcLlamada[]; informes: Map<string, InformeQc>; largos: Map<string, string> } {
  const largos = new Map<string, string>();
  const r = azar(semilla);
  const lista: QcLlamada[] = [];
  const informes = new Map<string, InformeQc>();
  const ahora = Date.now();
  for (let i = 0; i < n; i++) {
    const ci = Math.floor(r() ** 1.6 * (CLOSERS.length - 1));
    const closer = i === 0 ? CLOSERS[CLOSERS.length - 1] : CLOSERS[ci];
    const habilidad = 4 + ((ci * 37) % 5);
    const id = `demo_${i}`;
    const fecha = new Date(ahora - r() * 120 * 86_400_000).toISOString();
    const estado: QcLlamada["estado"] = r() < 0.04 ? "omitida" : r() < 0.02 ? "error" : "listo";
    const notas = Object.fromEntries(ETAPAS_QC.map((e) => {
      const sin = (e.id === "objeciones" && r() < 0.25) || (e.id === "apertura" && r() < 0.08);
      return [e.id, sin ? null : Math.max(1, Math.min(10, Math.round((habilidad + (r() - 0.5) * 6) * 2) / 2))];
    })) as Record<string, number | null>;
    const vals = Object.values(notas).filter((x): x is number => x !== null);
    const general = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
    const nObj = notas.objeciones === null ? 0 : 1 + Math.floor(r() * 3);
    const objeciones = Array.from({ length: nObj }, () => {
      const res = r();
      return {
        categoria: CATEGORIAS_OBJECION[Math.floor(r() ** 1.3 * CATEGORIAS_OBJECION.length)],
        cita: CITAS[Math.floor(r() * CITAS.length)], minuto: `${10 + Math.floor(r() * 40)}:${String(Math.floor(r() * 60)).padStart(2, "0")}`,
        respuesta: "Validó y ofreció plan de pagos, pero no aisló la objeción antes de responder.",
        resuelta: (res < 0.4 ? "si" : res < 0.7 ? "parcial" : "no") as "si" | "parcial" | "no", siguioMarco: r() < 0.5,
        mejorRespuesta: "Entiendo. Además de la plata, ¿hay algo más que te frene para arrancar hoy?",
      };
    });
    const sugerido = RESULTADOS_QC[Math.floor(r() * (RESULTADOS_QC.length - 1))];
    const prioridades = [
      { titulo: "Pedir la decisión y callarse", minuto: "41:10", porque: "Después del precio siguió hablando y le dio la salida.", fraseSugerida: "Con todo lo que me contaste, ¿arrancamos hoy?" },
      { titulo: "Sacar la meta en número", minuto: "08:30", porque: "La meta la puso el closer.", fraseSugerida: "¿Cuánto querés estar cobrando en seis meses?" },
      { titulo: "Aislar antes de responder", minuto: "44:02", porque: "Respondió a la primera objeción sin saber si había otra.", fraseSugerida: "Además de eso, ¿hay algo más?" },
    ];
    const frases = sugerido.startsWith("Compra") ? [] : [{ cita: CITAS[Math.floor(r() * CITAS.length)], minuto: "45:00", tema: ["Plata", "Pareja", "Miedo", "Tiempo"][Math.floor(r() * 4)] }];
    const q: QcLlamada = {
      id, grabacionId: id, sesionId: `ses_demo_${i}`, closer, prospecto: NOMBRES[Math.floor(r() * NOMBRES.length)], fecha, duracionMin: 20 + Math.floor(r() * 70),
      estado, motivoOmitida: estado === "omitida" ? "Reunión interna" : null, error: estado === "error" ? "529 overloaded" : null,
      notaGeneral: estado === "listo" ? general : null,
      resultadoSugerido: sugerido, resultadoMinuto: "44:57", resultadoDetalle: "2 pagos de US$ 1.250 con tarjeta; pagó el primero en la llamada.",
      pago: { programa: "Hackear IT", montoTotal: 2500, moneda: "USD", pagadoEnLlamada: 1250, metodo: "tarjeta", cuotas: 2, proximoPaso: null },
      objeciones, frasesNoCompra: frases, prioridades, habloCloserPct: 40 + Math.floor(r() * 40),
      resumen: "Llegó convencido. El closer conectó bien con su dolor pero soltó el precio en medio del pitch y no pidió la decisión. La palanca era cerrar con la llamada abierta.",
      costoUsd: 0.21,
    };
    for (const e of ETAPAS_QC) (q as unknown as Record<string, unknown>)[COLUMNA_NOTA[e.id]] = estado === "listo" ? notas[e.id] : null;
    /* Casi todas con informe largo; algunas todavía generándose. */
    if (estado === "listo" && r() < 0.85) { q.informeLargoEn = fecha; largos.set(id, largoDemo(q)); }
    lista.push(q);
    informes.set(id, {
      tipoLlamada: "venta", motivoNoVenta: null, prospecto: q.prospecto ?? null, resumen: q.resumen ?? "", notaGeneral: q.notaGeneral ?? null,
      etapas: ETAPAS_QC.map((e) => ({ etapa: e.id, nota: notas[e.id], minuto: "05:00", bien: "Hizo preguntas abiertas y escuchó.", mal: "No profundizó en el costo de seguir igual.", cita: "Contame un poco más de eso", fraseSugerida: "¿Y qué pasa si en seis meses seguís igual?" })),
      checklist: PUNTOS_CHECKLIST.map((p) => ({ punto: p.id, cubierto: r() < 0.7, minuto: "03:00", cita: "Gano 700 dólares" })),
      objeciones, frasesNoCompra: frases,
      resultado: { sugerido, minuto: "44:57", detalle: q.resultadoDetalle ?? "", programa: "Hackear IT", montoTotal: 2500, moneda: "USD", pagadoEnLlamada: 1250, metodo: "tarjeta", cuotas: 2, proximoPaso: null },
      calificacion: { veredicto: "CALIFICADO", porque: "Gana 3.600 y tiene ahorros: el problema es justo el que resuelve la mentoría." },
      prioridades, fortalezas: ["Usó un caso de éxito pertinente.", "Pidió confirmación seguido."], habloCloserPct: q.habloCloserPct ?? null,
    });
  }
  return { lista, informes, largos };
}
