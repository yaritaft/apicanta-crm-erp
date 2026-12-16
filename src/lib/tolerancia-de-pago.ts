import { diaDeNegocio } from "./dia-negocio";

/* ==================================================================
   La tolerancia de pago: 30 días (Liliana y Santi, 16/12).

   «No nos quedemos únicamente con la promesa del alumno de que va a pagar,
   permitiendo que pasen varios meses con cuotas pendientes mientras sigue
   teniendo acceso a toda la mentoría.»

   Qué pasaba: la app avisaba al closer el día antes, el día y el día después
   del vencimiento, y después nada. La baja dependía de que el closer marcara
   «Pido la baja por falta de pago» a mano, y no había un plazo acordado:
   el 16/12 había alumnos con 52, 63 y 122 días de atraso sin ninguna medida.

   Ahora hay un plazo y la app lo hace cumplir sola, con cuatro avisos:
     · aviso 1, el día que vence: al closer de la cuota;
     · aviso 2, a los 10 días de atraso: al closer, que le recuerde regularizar;
     · aviso 3, a los 20 días: al closer, se acerca el límite;
     · aviso 4, a los 30 días: al closer y a Santi, Aldana y Liliana (director,
       Finanzas y Customer Success). La cuota queda marcada «Pido la baja por
       falta de pago» por la app, y desde ahí sigue el camino de siempre
       (lib/bajas-falta-de-pago.ts): la pasada de cada hora le saca los accesos
       que dio la app y lo pasa a Outboarding.

   La misma regla vive en la base (supabase/tolerancia-de-pago-16-12.sql), que
   es la que manda los avisos todos los días a las 9. Esta copia es la que
   muestra el contador en las listas de cuotas vencidas («12 días · baja el
   26/12»): las dos cuentan días del calendario de Argentina.

   Lo que ya tenía más de 30 días cuando empezó la regla no se da de baja solo:
   se revisa (aviso «Revisar» a los mismos cuatro) y se decide a mano.
   ================================================================== */

export const DIAS_DE_TOLERANCIA = 30;
/* Los días de atraso en que sale cada aviso: el 1.º el día del vencimiento, el 4.º es la baja. */
export const DIAS_DE_CADA_AVISO = [0, 10, 20, 30] as const;
/* Desde este día del negocio la baja de los 30 días es automática. Lo que llegó a los 30 días antes se revisa a mano. */
export const BAJA_AUTOMATICA_DESDE = "2026-12-17";

const MS_DIA = 86_400_000;
const aMediodia = (dia: string) => Date.parse(`${dia}T12:00:00Z`);

/** Días del calendario (Argentina) entre el vencimiento y hoy: 0 el día que vence, negativo si todavía no venció. */
export function diasDeAtraso(vence: string, hoy: string): number {
  return Math.round((aMediodia(hoy) - aMediodia(diaDeNegocio(vence))) / MS_DIA);
}

/** El día (aaaa-mm-dd) en que se cumplen los 30 días de atraso: ese día sale el 4.º aviso y la baja. */
export function diaDeLaBaja(vence: string): string {
  return new Date(aMediodia(diaDeNegocio(vence)) + DIAS_DE_TOLERANCIA * MS_DIA).toISOString().slice(0, 10);
}

export type Tono = "accent" | "warning" | "danger";

export interface Atraso {
  dias: number;
  /* El último aviso que ya le tocó (1 a 4), o 0 si todavía no venció. */
  aviso: 0 | 1 | 2 | 3 | 4;
  diaDeLaBaja: string;
  /* Pasó los 30 días antes de que existiera la regla: no se dio de baja sola, se revisa a mano. */
  revisar: boolean;
  /* Para el casillero de la lista: «12 días · baja el 26/12», «Baja automática», «52 días · revisar». */
  texto: string;
  detalle: string;
  tono: Tono;
}

const ddmm = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const nDias = (n: number) => `${n} ${n === 1 ? "día" : "días"}`;

/** En qué punto de la tolerancia está una cuota vencida. */
export function atrasoDeCuota(vence: string, hoy: string): Atraso {
  const dias = diasDeAtraso(vence, hoy);
  const baja = diaDeLaBaja(vence);
  const aviso = (dias < 0 ? 0 : dias >= 30 ? 4 : dias >= 20 ? 3 : dias >= 10 ? 2 : 1) as Atraso["aviso"];
  const revisar = dias >= DIAS_DE_TOLERANCIA && baja < BAJA_AUTOMATICA_DESDE;
  const tono: Tono = dias >= 20 ? "danger" : dias >= 10 ? "warning" : "accent";
  if (revisar) {
    return { dias, aviso, diaDeLaBaja: baja, revisar, tono: "danger", texto: `${nDias(dias)} · revisar`,
      detalle: `Pasó los ${DIAS_DE_TOLERANCIA} días de tolerancia antes de que existiera la baja automática: hay que decidir a mano si se le da de baja.` };
  }
  if (dias >= DIAS_DE_TOLERANCIA) {
    return { dias, aviso, diaDeLaBaja: baja, revisar, tono: "danger", texto: `${nDias(dias)} · baja`,
      detalle: `Cumplió ${DIAS_DE_TOLERANCIA} días sin pagar el ${ddmm(baja)}: la app pidió la baja por falta de pago y le saca los accesos.` };
  }
  const faltan = DIAS_DE_TOLERANCIA - dias;
  return { dias, aviso, diaDeLaBaja: baja, revisar, tono, texto: `${nDias(dias)} · baja el ${ddmm(baja)}`,
    detalle: `Aviso ${aviso} de 4. Si no paga en ${nDias(faltan)} (el ${ddmm(baja)}), se le da de baja automáticamente y pierde los accesos.` };
}
