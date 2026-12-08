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

/* Un informe largo inventado con la forma exacta del de verdad (prompt-informe.ts: notas con «**Clave:**», línea de
   tiempo, etapas, lo que tenía que decir, descubrimiento, objeciones, programa, referido, nota y top 3): para probar el
   panel y el lector (leer-informe.ts) sin datos reales. */
export function largoDemo(q: QcLlamada): string {
  const dur = q.duracionMin ?? 45;
  const tramos = [0.04, 0.12, 0.18, 0.26, 0.08, 0.28, 0.04];
  let t = 0;
  const mm = (x: number) => `${String(Math.floor(x)).padStart(2, "0")}:${String(Math.round((x % 1) * 60)).padStart(2, "0")}`;
  const linea = ETAPAS_QC.map((e, i) => {
    const d = Math.max(0.5, Math.round(dur * tramos[i] * 2) / 2);
    const fila = `| ${e.titulo} | ${mm(t)}–${mm(t + d)} | ${String(d).replace(".", ",")} min |`;
    t += d;
    return fila;
  }).join("\n");
  const nota = (id: (typeof ETAPAS_QC)[number]["id"]) => (q[COLUMNA_NOTA[id]] as number | null) ?? null;
  const filas = ETAPAS_QC.map((e) => `| ${e.titulo} | ${nota(e.id) ?? "N/A — no aplicaba"}${nota(e.id) !== null ? "/10" : ""} | Hizo la parte del guion a medias. «Contame un poco más de cómo venís con eso, que me interesa entender bien» [0${e.id.length}:1${e.id.length}] |`).join("\n");
  const decir = ETAPAS_QC.map((e, i) => `- **${e.titulo} [${mm(i * 6 + 1)}]:** se salteó el paso del guion → «Frase de ejemplo para ${e.titulo.toLowerCase()}: con todo lo que me contaste, ¿qué te frena hoy?»`).join("\n");
  return `## PARTE 1 — Notas del prospecto

**Por qué agendó:** vio un video de Yari y quiere cambiar de trabajo.

**Situación actual:** desarrollador junior en una empresa local, 700 dólares por mes.

**Meta:** llegar a 3.000 dólares trabajando para afuera.

**Próximo paso acordado:** ${q.resultadoSugerido?.startsWith("Compra") ? "arranca el lunes con el onboarding" : "ninguno"}.

**Resultado:** ${q.resultadoSugerido}.

## PARTE 2 — Control de calidad

# ${q.closer}
### Informe de control de calidad
**${q.prospecto} · ${q.fecha?.slice(0, 10)}**
Duración: ${dur} min · Resultado: ${q.resultadoSugerido}
**¿Se presentó la mentoría y el precio?** Sí

**Seguimiento del informe anterior**

| Prioridad anterior | Estado | Evidencia |
|---|---|---|
| Pedir la decisión y callarse | Parcial | «¿Arrancamos?» [41:10] |
| Aislar antes de responder | No ejecutada | Sin evidencia en la transcripción |
| Meta en número | Cumplida | «¿Cuánto querés cobrar?» [08:30] |

**Línea de tiempo**

| Etapa | Minutos | Duración |
|---|---|---|
${linea}

**Etapas (contra el guion de Apicanta)**

| Etapa | Nota | Evidencia (cita del closer) |
|---|---|---|
${filas}

**Lo que tenía que decir**
${decir}

**Descubrimiento a detalle**
Preguntas del closer: 32 · Reparto de habla: 35 % prospecto / 65 % closer

| Punto | ✔/✘ | Cita |
|---|---|---|
| Por qué agendó | ✔ | «Vi el video de Yari» [01:10] |
| Ingreso en número | ✔ | «Gano 700» [03:20] |
| Quién más decide | ✘ | — |
| Recursos para invertir | ✘ | — |

**Objeciones de la llamada (total: 5)**

| # | Categoría | Cita | Manejo | ¿Se resolvió? |
|---|---|---|---|---|
| 1 | Dinero | «No tengo la plata ahora» [38:10] | Ofreció cuotas sin preguntar cuánto podía | No |
| 2 | Pareja | «Lo tengo que hablar con mi esposa» [40:02] | Pidió sumarla a una llamada | Parcial |
| 3 | Tiempo | «¿Cuáles son los horarios?» [35:32] | Respondió con datos: quedan grabadas | Sí |
| 4 | Certeza | «¿Y si no consigo trabajo?» [42:40] | Contó un caso parecido | Sí |
| 5 | Dinero | «Cobro el 10» [44:00] | Le ofreció una reserva | No |

**Peor manejada: Dinero.** Aisló bien, pero no pasó a disipar: no preguntó cuánto podía por mes ni armó la cuota.

**Programa y pago**
- Programa ofrecido: Hackear IT
- Precio dicho: US$ 2.500 [33:52]
- Forma de pago: 2 pagos con tarjeta
- Pagó en la llamada: ${q.resultadoSugerido?.startsWith("Compra") ? "Sí, el primero" : "No"}
- ¿Era el programa para su perfil? Sí. Gana poco y tiene la base técnica.

**Pedido de referido**
No aplica: no compró.

---

## Nota general de la llamada: ${q.notaGeneral ?? "—"}/10
Una llamada correcta en la primera mitad que se cae en el cierre: no pidió la decisión y no dejó próximo paso con fecha.

**Top 3 prioridades para la próxima llamada**
1. **Pedir la decisión** — en el [41:10] siguió hablando después del precio. Frase: «Con todo lo que me contaste, ¿arrancamos hoy o preferís reservar tu lugar?»
2. **Meta en número** — en el [08:30] el número lo puso el closer. Preguntar: «¿Cuánto querés estar cobrando en seis meses, en número, y para qué?»
3. **Aislar la objeción** — en el [44:02] respondió sin saber si había otra. Frase: «Además de la plata, ¿hay algo más que te frene para arrancar hoy?»`;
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
