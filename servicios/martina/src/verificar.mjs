import { atender } from "./agente.mjs";
import { cuentaDe, hayBase } from "./base.mjs";
import { config, hoyAR } from "./config.mjs";
import { leccionesPara } from "./memoria.mjs";

const legibleCorto = (t) => String(t ?? "").replace(/\n/g, " ").slice(0, 400);

/* Chequear contra la app lo que se afirma en un canal (Juan, 11/12: «que Julieta haga lo mismo que Liliana», que vio que el
   teléfono de una venta anunciada era de otro cliente y le preguntó al closer). No es una lista de casos: Julieta mira qué
   datos se afirman y los busca en el ERP con sus herramientas de lectura; lo que aprende mirando al equipo (lecciones,
   memoria.mjs) le dice qué suele convenir mirar. Nunca cambia datos: si algo no coincide, pregunta una vez en el hilo.
   Lee con la cuenta de la rutina (un dueño) para poder ver a quién es de verdad un teléfono o un mail; por eso en el hilo
   no cuenta datos de otros clientes (dice «figura en otra ficha», no de quién). Mientras config.verificar no sea "si",
   lo que habría escrito le llega sólo a quienes reciben los informes y están en ese canal. */
export function crearVerificador({ api, elEquipo, log, cerebro = null, cambiosDocs = null, atenderCon = atender }) {
  return async function verificarDatos({ canal, nombreCanal, msg, datos, prueba, testers = [], yaContestaron = () => false }) {
  const gente = await elEquipo();
  const autor = gente.find((p) => p.id === msg.user);
  const mail = config.rutinaComo || config.soloPara[0];
  const cuenta = hayBase() && mail ? await cuentaDe(mail).catch(() => null) : null;
  if (!autor || !cuenta) return;
  const lecciones = leccionesPara(25);
  const texto = `[Chequeo silencioso en ${nombreCanal}: nadie te está preguntando nada] ${autor.nombre} escribió:
«${legibleCorto(msg.texto)}»
Datos que afirma: ${datos || "los del mensaje"}
${lecciones ? `Lo que el equipo suele chequear (lecciones que aprendiste mirándolos):\n${lecciones}\n` : ""}
Primero consultá, siempre, antes de decidir nada (con consultar, varias veces si hace falta):
1. Cada teléfono del mensaje en contactos y en leads (comparando sólo los últimos 8 dígitos, porque el formato y el código de país cambian) y cada mail. Mirá a nombre de quién está cada uno.
2. Al cliente por su nombre: su ficha, su venta (programa, monto, plan de cuotas), sus cobros de pasarela y su contrato.
Recién con eso decidí. No cambies nada.
- Si un teléfono o un mail del mensaje figura a nombre de OTRA persona, o el monto, el programa o el plan no son los de la venta cargada, eso no coincide: avisalo aunque lo demás esté bien.
- Si todo coincide, o lo único que pasa es que todavía no se cargó (es normal que tarde un rato), respondé sólo NADA.
- Si algo no coincide: tu respuesta es EXACTAMENTE el mensaje para el hilo. Corto, como alguien atento del equipo, en minúscula y sin signos de apertura, mencionando a <@${autor.id}>: qué viste en la app y la pregunta («en la app ese número figura en otra ficha, es otro?»). Lo lee todo el canal: decí QUÉ dato no coincide (el monto, el programa, el plan, el teléfono) pero nunca escribas el valor que figura en la app, ni si está pagada, ni de quién es otra ficha, ni datos de otros clientes; no acuses y no corrijas vos.`;
  const r = await atenderCon({
    clave: `verificar:${canal}:${msg.ts}`, texto, lugar: "canal", hoy: hoyAR(), equipoSlack: gente, slackId: autor.id, esDirector: false,
    cerebro, cambiosDocs, soporte: true, exigeConsulta: true, persona: { nombre: autor.nombre, mail: cuenta.email, cuenta },
  });
  const respuesta = String(r.texto ?? "").trim();
  if (!respuesta || /^nada\b/i.test(respuesta)) { log(`Verificar en ${nombreCanal} (${autor.nombre}): todo coincide.`); return; }
  log(`Verificar en ${nombreCanal} (${autor.nombre}): algo no coincide${prueba ? " (prueba)" : ""}.`);
  if (prueba) {
    for (const p of gente.filter((g) => config.informesPara.includes(g.mail) && testers.includes(g.id))) {
      const dm = (await api("conversations.open", { users: p.id })).channel.id;
      await api("chat.postMessage", { channel: dm, text: `_(prueba) en ${nombreCanal} ${autor.nombre} escribió:_\n>${legibleCorto(msg.texto)}\n_lo chequeé contra la app y le habría escrito en el hilo:_\n${respuesta}` });
    }
    return;
  }
  if (yaContestaron()) { log(`Verificar en ${nombreCanal}: mientras miraba ya lo contestaron.`); return; }
  await api("chat.postMessage", { channel: canal, thread_ts: msg.hilo || msg.ts, text: respuesta });
  return true; // preguntó en el hilo: canales.mjs espera la respuesta
};
}
