/* ==================================================================
   Buscar a una persona aunque el nombre no esté escrito igual.

   Mariano (30/11) buscaba a «solomon» en el CRM y le daba 0: en la base es
   Ezequiel SALOMON. Pensó que el buscador sólo miraba sus llamadas. Una letra
   de diferencia, las palabras al revés («Salomon Ezequiel») o un teléfono con
   espacios no pueden dejar a alguien invisible.

   Se busca en tres pasos y se usa el primero que encuentra algo:
     1. tal cual está escrito (como siempre);
     2. todas las palabras, en cualquier orden, o el teléfono por sus números;
     3. lo más parecido: cada palabra a una letra de diferencia (dos, si es
        larga), también mientras se está escribiendo. La pantalla lo dice.
   ================================================================== */

export const textoNormal = (s: string | null | undefined): string =>
  String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

const palabras = (s: string): string[] => s.split(/[^a-z0-9ñ]+/).filter(Boolean);
const numeros = (s: string): string => s.replace(/\D/g, "");

/** Cuántas letras hay que cambiar, sacar, sumar o dar vuelta para pasar de una a otra; `tope + 1` si son más que `tope`. */
export function letrasDeDiferencia(a: string, b: string, tope: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > tope) return tope + 1;
  let antes2: number[] = [];
  let antes = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const fila = [i];
    let menor = i;
    for (let j = 1; j <= b.length; j++) {
      const igual = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(antes[j] + 1, fila[j - 1] + 1, antes[j - 1] + igual);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, antes2[j - 2] + 1);
      fila.push(v);
      if (v < menor) menor = v;
    }
    if (menor > tope) return tope + 1;
    antes2 = antes;
    antes = fila;
  }
  return antes[b.length];
}

/* Una palabra corta tiene que estar igual: con una letra de diferencia, «ana» es «eva». */
const tolera = (largo: number): number => (largo < 4 ? 0 : largo < 8 ? 1 : 2);

/** ¿`buscada` se parece a `palabra`? La palabra entera o, mientras se escribe, su comienzo. */
function seParece(buscada: string, palabra: string): boolean {
  const t = tolera(buscada.length);
  if (t === 0) return palabra.startsWith(buscada);
  if (letrasDeDiferencia(buscada, palabra, t) <= t) return true;
  return palabra.length > buscada.length && letrasDeDiferencia(buscada, palabra.slice(0, buscada.length), t) <= t;
}

/** Paso 1: lo escrito está, tal cual, en alguno de los textos. */
export function coincideTalCual(q: string, textos: readonly (string | null | undefined)[]): boolean {
  const t = textoNormal(q);
  return !t || textos.some((x) => textoNormal(x).includes(t));
}

/** Paso 2: todas las palabras, en cualquier orden; o un teléfono, por sus números (con 6 o más). */
export function coincidePorPalabras(q: string, textos: readonly (string | null | undefined)[]): boolean {
  const t = textoNormal(q);
  if (!t) return true;
  if (/^[+\d\s().-]+$/.test(t) && numeros(t).length >= 6) return textos.some((x) => numeros(String(x ?? "")).includes(numeros(t)));
  const todo = textos.map((x) => textoNormal(x)).join(" ");
  const ps = palabras(t);
  return ps.length > 0 && ps.every((p) => todo.includes(p));
}

/** Paso 3: cada palabra se parece a alguna. Los números no se adivinan: un teléfono o un DNI parecido es de otra persona. */
export function coincideParecido(q: string, textos: readonly (string | null | undefined)[]): boolean {
  const t = textoNormal(q);
  /* Un mail escrito entero se busca por lo que va antes de la arroba (el dominio se repite en todos). */
  const ps = palabras(t.includes("@") ? t.slice(0, t.indexOf("@")) : t);
  if (!ps.length || ps.some((p) => /\d/.test(p) && numeros(p).length > 2) || ps.every((p) => p.length < 4)) return false;
  const hay = textos.flatMap((x) => { const y = textoNormal(x); return palabras(y.includes("@") ? y.slice(0, y.indexOf("@")) : y); });
  return ps.every((p) => hay.some((h) => seParece(p, h)));
}

export interface Busqueda<T> {
  filas: T[];
  /* Nadie coincide tal cual: son los más parecidos (la pantalla lo avisa). */
  parecidos: boolean;
}

/** Busca en los tres pasos. Sin nada escrito devuelve todo. `textos`: dónde se mira cada fila; `nombres`: con qué se compara «parecido»
 *  (el nombre y el mail; nunca las notas, que se parecen a cualquier cosa). */
export function buscarPersonas<T>(
  filas: readonly T[], q: string, textos: (f: T) => readonly (string | null | undefined)[], nombres: (f: T) => readonly (string | null | undefined)[] = textos,
): Busqueda<T> {
  if (!textoNormal(q)) return { filas: [...filas], parecidos: false };
  const exactas = filas.filter((f) => coincideTalCual(q, textos(f)));
  if (exactas.length) return { filas: exactas, parecidos: false };
  const porPalabras = filas.filter((f) => coincidePorPalabras(q, textos(f)));
  if (porPalabras.length) return { filas: porPalabras, parecidos: false };
  const parecidas = filas.filter((f) => coincideParecido(q, nombres(f)));
  return { filas: parecidas, parecidos: parecidas.length > 0 };
}
