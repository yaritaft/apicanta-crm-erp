import type { ResultadoAlumno } from "@/lib/clientes-cs";
import type { RespuestaTestimonio, ResultadoResell } from "@/lib/cierre-resell";
import type { ColorCrm } from "@/lib/types";

/* Cómo se dice cada respuesta al cerrar una llamada de resell: las mismas palabras en «Cerrar la llamada» y en «Cerrar el día». */
export const RESULTADOS_RESELL: { valor: ResultadoResell; nombre: string; sub: string; color: ColorCrm }[] = [
  { valor: "si", nombre: "Sí, compró", sub: "Renovó o subió de programa", color: "verde2" },
  { valor: "activo", nombre: "No: sigue como alumno activo", sub: "Todavía tiene el programa vigente", color: "azul1" },
  { valor: "outboarding", nombre: "No: pasa a outboarding", sub: "No quiere renovar", color: "rojo1" },
  { valor: "seguimiento", nombre: "Todavía no: queda en seguimiento", sub: "La llamada sigue abierta hasta que se defina", color: "amarillo2" },
  /* Lili, 20/11. */
  { valor: "no-se-presento", nombre: "No se presentó", sub: "La llamada no se hizo: queda cerrada", color: "gris1" },
];

/* Santi, 04/12: para analizar quién renueva según cómo le fue. */
export const SUB_MENTORIA: Record<ResultadoAlumno, string> = {
  "Caso de éxito": "Consiguió el resultado (trabajo, aumento, cliente)",
  "No logró resultado": "Hizo la mentoría pero todavía no consiguió el resultado",
  "No hizo la mentoría": "No la cursó o la dejó al principio",
};

export const TESTIMONIOS_RESELL: { valor: Exclude<RespuestaTestimonio, "">; nombre: string; sub?: string; color: ColorCrm }[] = [
  { valor: "Grabó", nombre: "Sí, grabamos", sub: "Después pegás el link de la grabación", color: "verde2" },
  { valor: "Se reagenda", nombre: "Se reagenda", sub: "La nueva agenda entra sola por Calendly", color: "amarillo2" },
  { valor: "No quiso grabar", nombre: "No quiso grabar", color: "rojo1" },
  { valor: "no-se-presento", nombre: "No se presentó", sub: "La llamada no se hizo: el testimonio vuelve a «Pendiente de agendar»", color: "gris1" },
  { valor: "no-era", nombre: "No era para testimonio", sub: "Fue sólo para el resell", color: "gris1" },
];

export const nombreDePrograma = (p: string) => (p === "Renueva" ? "Renueva la mentoría" : p);
