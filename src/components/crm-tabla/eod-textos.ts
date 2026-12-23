/* Lo que comparten los pasos del cierre del día (Eod, EodResell). */
export const HORA = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit", hour12: false });

/* El nombre de pila, escrito como nombre: en Calendly cada uno lo carga
   como quiere («EDISON», «sebastian»). */
export const nombreDePila = (nombre: string) => {
  const n = nombre.trim().split(/\s+/)[0] ?? "";
  return n ? n.charAt(0).toLocaleUpperCase("es") + n.slice(1).toLocaleLowerCase("es") : nombre;
};
