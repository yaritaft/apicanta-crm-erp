import { fecha, hora } from "./format";

const dia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** «hoy a las 14:32», «ayer a las 18:05», «26 dic a las 9:10»: de cuándo son unos datos, para decirlo en una frase. */
export function deCuandoSon(ms: number, ahora: Date): string {
  const d = new Date(ms), iso = d.toISOString();
  const dias = Math.round((dia(ahora) - dia(d)) / 86_400_000);
  return `${dias === 0 ? "hoy" : dias === 1 ? "ayer" : fecha(iso)} a las ${hora(iso)}`;
}
