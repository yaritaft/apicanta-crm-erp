/* Los mensajes de cada conversación, de a uno y en orden. Lo que la misma persona escribe seguido (en el mismo lugar) se junta
   en un solo pedido, y lo que llega mientras contesta espera su turno. Conversaciones distintas van en paralelo. */
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const juntos = (a, b) => a.user === b.user && (a.thread_ts ?? "") === (b.thread_ts ?? "");

/** Varios mensajes seguidos como uno: el texto en orden, los archivos juntos y el lugar del último. */
export function juntar(evs) {
  if (evs.length === 1) return evs[0];
  const files = evs.flatMap((e) => e.files ?? []);
  return { ...evs.at(-1), text: evs.map((e) => e.text ?? "").filter(Boolean).join("\n"), files, subtype: files.length ? "file_share" : undefined, sobreTareas: evs.flatMap((e) => e.sobreTareas ?? []), anteriores: evs.slice(0, -1).map((e) => e.ts) };
}

/** calma: cuánto espera sin mensajes nuevos antes de contestar; tope: lo máximo que espera. */
/** esCharla(ev): las que son una sola conversación (el privado); lo demás va por hilo. */
export function crearCola({ atender, esCharla = (ev) => ev.channel_type === "im", calma = 2500, tope = 10_000 }) {
  const colas = new Map(); // conversación → { pendientes, corriendo, ultimo }
  return function encolar(ev) {
    const k = esCharla(ev) ? ev.channel : `${ev.channel}:${ev.thread_ts ?? ev.ts}`;
    const c = colas.get(k) ?? { pendientes: [], corriendo: null, ultimo: 0 };
    colas.set(k, c);
    c.pendientes.push(ev);
    c.ultimo = Date.now();
    c.corriendo ??= (async () => {
      try {
        while (c.pendientes.length) {
          const desde = Date.now();
          while (Date.now() - c.ultimo < calma && Date.now() - desde < tope) await dormir(Math.max(20, calma - (Date.now() - c.ultimo)));
          const tanda = [c.pendientes.shift()];
          while (c.pendientes.length && juntos(c.pendientes[0], tanda[0])) tanda.push(c.pendientes.shift());
          await atender(juntar(tanda));
        }
      } finally { c.corriendo = null; if (!c.pendientes.length) colas.delete(k); }
    })();
    return c.corriendo;
  };
}
