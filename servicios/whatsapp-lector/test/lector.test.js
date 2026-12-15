import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { crearLector } from '../src/lector.js';

/* El lector entero, con un WhatsApp de mentira (un socket que se maneja a
   mano), un cliente de la app de mentira y un reloj que se adelanta cuando se
   le pide: se prueba la conexión, los avisos, los latidos y las caídas sin red. */

const vaciar = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };

function reloj(inicio = '2026-10-07T18:00:00.000Z') {
  let t = Date.parse(inicio);
  let n = 0;
  const timers = new Map();
  return {
    ahora: () => new Date(t),
    temporizadores: {
      setTimeout: (f, ms) => { const id = ++n; timers.set(id, { f, en: t + ms, cada: 0 }); return id; },
      setInterval: (f, ms) => { const id = ++n; timers.set(id, { f, en: t + ms, cada: ms }); return id; },
      clearTimeout: (id) => { timers.delete(id); },
      clearInterval: (id) => { timers.delete(id); },
    },
    async avanzar(ms) {
      const hasta = t + ms;
      for (;;) {
        const prox = [...timers.entries()].filter(([, x]) => x.en <= hasta).sort((a, b) => a[1].en - b[1].en)[0];
        if (!prox) break;
        const [id, x] = prox;
        t = x.en;
        if (x.cada) x.en += x.cada; else timers.delete(id);
        x.f();
        await vaciar();
      }
      t = hasta;
      await vaciar();
    },
    activos: () => timers.size,
    /** Pasa el tiempo sin disparar temporizadores: lo que tarda una pausa o un pedido a la red mientras el código espera. */
    saltar(ms) { t += ms; },
  };
}

function baileysFalso() {
  const sockets = [];
  const hacerSocket = (config) => {
    const sock = {
      config, ev: new EventEmitter(), grupos: {}, llamadas: [], terminado: false, lidMapa: {},
      async groupFetchAllParticipating() { sock.llamadas.push('fetchAll'); return structuredClone(sock.grupos); },
      async groupMetadata(id) {
        sock.llamadas.push(`meta:${id}`);
        if (!sock.grupos[id]) throw new Error('item-not-found');
        return structuredClone(sock.grupos[id]);
      },
      end() { sock.terminado = true; },
      signalRepository: { lidMapping: { getPNForLID: async (lid) => sock.lidMapa[lid] ?? null } },
      sendMessage() { throw new Error('el lector NO debería mandar mensajes'); },
      readMessages() { throw new Error('el lector NO debería marcar nada como leído'); },
      sendPresenceUpdate() { throw new Error('el lector NO debería cambiar su presencia'); },
    };
    /* Un socket nuevo arranca con los grupos del anterior: es el mismo WhatsApp. */
    if (sockets.length) sock.grupos = sockets[0].grupos;
    sockets.push(sock);
    return sock;
  };
  const out = {
    default: hacerSocket, sockets,
    guardadas: [],
    /** Lo que fue pasando con la sesión, en orden (para probar que la carpeta se prepara antes de usarla). */
    orden: [],
    useMultiFileAuthState: async (dir) => {
      out.orden.push('baileys:sesion');
      return { state: { dir }, saveCreds: async () => { out.guardadas.push(`${dir}#${sockets.length}`); } };
    },
    fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 1] }),
    DisconnectReason: {
      loggedOut: 401, restartRequired: 515, connectionReplaced: 440, connectionClosed: 428, connectionLost: 408, timedOut: 408,
      forbidden: 403, badSession: 500, multideviceMismatch: 411,
    },
  };
  return out;
}

function clienteFalso() {
  const c = {
    grupos: [], latidos: [], opciones: [], falla: false, fallaLatido: false,
    /** Lo que contesta la app a una foto o un aviso (por ejemplo { ignorada: '…' }). */
    respuesta: {},
    /** Se llama con cada cosa que sale hacia la app: sirve para que pase el tiempo mientras «tarda» el pedido. */
    alEnviar: null,
    async enviarGrupo(cuerpo) {
      c.grupos.push(structuredClone(cuerpo));
      c.alEnviar?.(cuerpo);
      return c.falla ? { ok: false, status: 503, error: 'caída', reintentable: true } : { ok: true, status: 200, respuesta: c.respuesta };
    },
    async enviarLatido(cuerpo, opciones) {
      c.latidos.push(structuredClone(cuerpo));
      c.opciones.push(opciones);
      return c.fallaLatido ? { ok: false, status: 503, error: 'caída', reintentable: true } : { ok: true, status: 200, respuesta: {} };
    },
  };
  return c;
}

const G1 = '120363000000000001@g.us';
const G2 = '120363000000000002@g.us';
const G3 = '120363000000000003@g.us';
const P = (n) => `54911555500${String(n).padStart(2, '0')}`;
const jid = (n) => `${P(n)}@s.whatsapp.net`;

function armar({ config = {}, grupos, pausaAvanza = false } = {}) {
  const r = reloj();
  const b = baileysFalso();
  const cliente = clienteFalso();
  const lineas = [];
  const f = (nivel) => (m) => lineas.push([nivel, String(m)]);
  const log = { info: f('info'), warn: f('warn'), error: f('error'), debug: f('debug') };
  const qrs = [];      // lo que se dibujó en la terminal (sólo con --qr-terminal)
  const movidas = [];  // las veces que se apartó la sesión
  const preparadas = [];  // las veces que se preparó la carpeta de la sesión
  const cfg = {
    authDir: './auth-de-prueba', gruposRegex: /webinar|taller/i, gruposRegexTexto: 'webinar|taller',
    latidoCadaMs: 120_000, fotoCadaMs: 6 * 3_600_000, qrEnTerminal: false, ...config,
  };
  const datos = grupos ?? {
    [G1]: { id: G1, subject: 'Webinar 08/10 - Grupo 1', participants: [{ id: jid(1) }, { id: '100000000000002@lid', phoneNumber: jid(2) }, { id: '100000000000003@lid' }] },
    [G2]: { id: G2, subject: 'Familia', participants: [{ id: jid(99) }] },
  };
  /* Los grupos de WhatsApp se cargan en cuanto nace el primer socket (y los comparten los que vengan después). */
  const original = b.default;
  b.default = (c) => { const s = original(c); if (b.sockets.length === 1) s.grupos = datos; return s; };
  const fallos = { imagen: false, mover: false };
  const lector = crearLector({
    config: cfg, baileys: b, log, cliente, loggerBaileys: { silencio: true },
    qr: {
      /* La imagen lleva el texto adentro (en base64): así las pruebas saben qué código es cuál. */
      imagen: async (texto) => { if (fallos.imagen) throw new Error('sin librería'); return imagenDe(texto); },
      terminal: { generate: (codigo, opciones) => qrs.push([codigo, opciones]) },
    },
    moverSesion: async (dir) => { if (fallos.mover) throw new Error('permiso denegado'); movidas.push(dir); },
    prepararSesion: async (dir) => { preparadas.push(dir); b.orden.push('preparar'); },
    ahora: r.ahora, temporizadores: r.temporizadores, azar: () => 0.5,
    /* Por defecto las pausas no cuestan tiempo; con `pausaAvanza`, pasa el reloj (sin disparar temporizadores). */
    pausar: async (ms) => { if (pausaAvanza) r.saltar(ms); },
  });
  return { r, b, cliente, lineas, qrs, movidas, preparadas, fallos, lector, cfg };
}

const imagenDe = (texto) => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><desc>${texto}</desc></svg>`).toString('base64')}`;
const textoDe = (dataUrl) => /<desc>(.*)<\/desc>/.exec(Buffer.from(dataUrl.split(',')[1], 'base64').toString('utf8'))?.[1];

const socket = (a) => a.b.sockets.at(-1);
/* Un evento de WhatsApp: se emite y se deja terminar lo que dispara, antes de adelantar el reloj. */
async function emitir(a, evento, carga, sock = socket(a)) { sock.ev.emit(evento, carga); await vaciar(); }
async function abrir(a) {
  await a.lector.iniciar();
  await vaciar();
  socket(a).ev.emit('connection.update', { connection: 'open' });
  await vaciar();
}
const cierre = (codigo) => ({ connection: 'close', lastDisconnect: { error: { output: { statusCode: codigo } }, date: new Date() } });

test('al conectarse manda el latido y la foto de los grupos que coinciden, y nada de los demás', async () => {
  const a = armar();
  await abrir(a);

  assert.deepEqual(a.cliente.latidos.map((l) => [l.estado, l.conectado, l.grupos]), [['reconectando', false, 0], ['conectado', true, 0]], 'primero vivo y sin conexión; después conectado');
  assert.equal(a.cliente.grupos.length, 1, 'sólo el grupo de Webinar: «Familia» no coincide con GRUPOS_REGEX');
  const foto = a.cliente.grupos[0];
  assert.equal(foto.evento, 'foto');
  assert.deepEqual(foto.grupo, { id: G1, nombre: 'Webinar 08/10 - Grupo 1' });
  assert.deepEqual(foto.participantes, [P(1), P(2)], 'el que WhatsApp muestra por LID, sin teléfono, no se manda');
  assert.deepEqual([foto.total, foto.sinTelefono], [3, 1]);
  assert.equal(a.lector.estado().conectado, true);
  assert.deepEqual(a.lector.estado().grupos, [{ id: G1, nombre: 'Webinar 08/10 - Grupo 1' }]);
  assert.ok(a.lineas.some(([, m]) => /1 sin teléfono visible|1 sin teléfono/.test(m) || /sin teléfono visible/.test(m)));
});

test('el socket se arma de sólo lectura: sin aparecer en línea, sin historial, sin QR en la consola de Baileys', async () => {
  const a = armar();
  await a.lector.iniciar();
  await vaciar();
  const c = socket(a).config;
  assert.equal(c.markOnlineOnConnect, false);
  assert.equal(c.syncFullHistory, false);
  assert.equal(c.shouldSyncHistoryMessage, undefined, 'el historial se deja como lo pide Baileys por defecto: apagarlo todo le saca los mapeos de LID a teléfono');
  assert.equal(c.printQRInTerminal, false);
  assert.equal(c.generateHighQualityLinkPreview, false);
  assert.deepEqual(c.auth, { dir: './auth-de-prueba' });
  assert.deepEqual(c.version, [2, 3000, 1]);
  assert.equal(c.browser[0], 'Apicanta Lector');
  assert.equal(await c.getMessage(), undefined);
  /* Nada en el lector llegó a tocar los métodos de escritura (si lo hubiera hecho, habría explotado). */
  await a.lector.detener();
});

test('la primera vez no hay terminal: el código QR se manda a la app como imagen, apenas WhatsApp da uno nuevo', async () => {
  const a = armar();
  await a.lector.iniciar();
  await vaciar();
  await emitir(a, 'connection.update', { qr: 'CODIGO-QR-1' });
  assert.deepEqual(a.qrs, [], 'no se dibuja en la terminal');
  let l = a.cliente.latidos.at(-1);
  assert.deepEqual([l.estado, l.conectado], ['esperando_qr', false]);
  assert.match(l.qr, /^data:image\/svg\+xml;base64,/);
  assert.equal(textoDe(l.qr), 'CODIGO-QR-1');
  assert.deepEqual(a.cliente.opciones.at(-1), { sinReintentos: true }, 'un código no se reintenta: el próximo lo reemplaza');
  assert.deepEqual([a.lector.estado().conexion, a.lector.estado().hayQr], ['esperando_qr', true]);

  /* WhatsApp da otro cada ~20 segundos: sale enseguida, sin esperar al latido de los 2 minutos. */
  const antes = a.cliente.latidos.length;
  await a.r.avanzar(20_000);
  await emitir(a, 'connection.update', { qr: 'CODIGO-QR-2' });
  assert.equal(a.cliente.latidos.length, antes + 1);
  l = a.cliente.latidos.at(-1);
  assert.equal(textoDe(l.qr), 'CODIGO-QR-2');
  assert.ok(a.lineas.some(([, m]) => /Ajustes → WhatsApp/.test(m)), 'dice dónde está el código');
});

test('esperando_qr → conectado: el código se borra de la app apenas se escanea', async () => {
  const a = armar();
  await a.lector.iniciar();
  await vaciar();
  await emitir(a, 'connection.update', { qr: 'CODIGO-QR-1' });
  /* Se escanea: WhatsApp pide reiniciar la conexión (515) y vuelve conectado. */
  await emitir(a, 'connection.update', cierre(515));
  await a.r.avanzar(0);
  assert.equal(a.b.sockets.length, 2, 'reconecta enseguida');
  await emitir(a, 'connection.update', { connection: 'open' }, socket(a));
  const estados = a.cliente.latidos.map((x) => x.estado);
  assert.deepEqual(estados.slice(0, 4), ['reconectando', 'esperando_qr', 'reconectando', 'conectado']);
  const ultimo = a.cliente.latidos.at(-1);
  assert.equal(ultimo.estado, 'conectado');
  assert.equal('qr' in ultimo, false, 'conectado no lleva código');
  assert.equal(a.lector.estado().hayQr, false);
  assert.equal(a.lector.estado().conectado, true);
  /* Los latidos de después tampoco lo traen. */
  await a.r.avanzar(5 * 60_000);
  assert.ok(a.cliente.latidos.every((x, i) => i === 0 || x.estado !== 'conectado' || !('qr' in x)));
});

test('el latido de los 2 minutos lleva el código sólo si todavía sirve (menos de 45 segundos)', async () => {
  const a = armar();
  await a.lector.iniciar();
  await vaciar();
  await emitir(a, 'connection.update', { qr: 'CODIGO-QR-1' });
  await a.r.avanzar(30_000);
  const antes = a.cliente.latidos.length;
  await a.r.avanzar(120_000);
  const periodicos = a.cliente.latidos.slice(antes);
  assert.ok(periodicos.length >= 1);
  assert.equal(periodicos[0].estado, 'esperando_qr');
  assert.equal('qr' in periodicos[0], false, 'a los 2 minutos el código ya venció: no se manda uno vencido');
});

test('el código QR no se escribe en ningún registro', async () => {
  const a = armar();
  await a.lector.iniciar();
  await vaciar();
  await emitir(a, 'connection.update', { qr: 'SECRETO-DEL-QR-1' });
  await emitir(a, 'connection.update', { qr: 'SECRETO-DEL-QR-2' });
  await emitir(a, 'connection.update', cierre(515));
  await a.r.avanzar(1000);
  assert.ok(a.lineas.length > 0);
  const imagen = a.cliente.latidos.find((x) => x.qr).qr;
  for (const [, m] of a.lineas) {
    assert.ok(!m.includes('SECRETO-DEL-QR'), `un registro lleva el código: ${m}`);
    assert.ok(!m.includes(imagen.slice(30, 80)), 'ni la imagen');
  }
});

test('con --qr-terminal también se dibuja en la terminal (para depurar)', async () => {
  const a = armar({ config: { qrEnTerminal: true } });
  await a.lector.iniciar();
  await vaciar();
  await emitir(a, 'connection.update', { qr: 'CODIGO-QR-1' });
  assert.deepEqual(a.qrs, [['CODIGO-QR-1', { small: true }]]);
  assert.equal(textoDe(a.cliente.latidos.at(-1).qr), 'CODIGO-QR-1', 'y se manda a la app igual');
});

test('si no se puede armar la imagen del código, lo dice y sigue sin romper nada', async () => {
  const a = armar();
  await a.lector.iniciar();
  await vaciar();
  a.fallos.imagen = true;
  await emitir(a, 'connection.update', { qr: 'CODIGO-QR-1' });
  assert.ok(a.lineas.some(([n, m]) => n === 'error' && /imagen del código QR/.test(m)));
  assert.equal(a.lector.estado().conexion, 'reconectando', 'sin imagen no se dice que espera el escaneo');
  a.fallos.imagen = false;
  await emitir(a, 'connection.update', { qr: 'CODIGO-QR-2' });
  assert.equal(a.lector.estado().conexion, 'esperando_qr');
});

test('quién entra y quién sale se avisa en lotes: tres entradas seguidas son un solo pedido', async () => {
  const a = armar();
  await abrir(a);
  const antes = a.cliente.grupos.length;
  await emitir(a, 'group-participants.update', { id: G1, action: 'add', participants: [{ id: jid(11) }] });
  await a.r.avanzar(500);
  await emitir(a, 'group-participants.update', { id: G1, action: 'add', participants: [jid(12), jid(13)] });
  await emitir(a, 'group-participants.update', { id: G1, action: 'remove', participants: [{ id: jid(1) }] });
  await emitir(a, 'group-participants.update', { id: G1, action: 'promote', participants: [{ id: jid(2) }] });
  assert.equal(a.cliente.grupos.length, antes, 'todavía no salió nada: se junta unos segundos');
  await a.r.avanzar(2500);

  const nuevos = a.cliente.grupos.slice(antes);
  assert.equal(nuevos.length, 2, 'uno de los que entraron y uno de los que salieron');
  const entraron = nuevos.find((x) => x.evento === 'entro');
  const salieron = nuevos.find((x) => x.evento === 'salio');
  assert.deepEqual(entraron.participantes.sort(), [P(11), P(12), P(13)]);
  assert.deepEqual(salieron.participantes, [P(1)]);
  assert.deepEqual(entraron.grupo, { id: G1, nombre: 'Webinar 08/10 - Grupo 1' });
  assert.ok(entraron.en <= '2026-10-07T18:00:01.000Z' || entraron.en.startsWith('2026-10-07T18:00'), 'lleva la hora en que pasó');
});

test('con la versión 6.7 los participantes de un aviso son textos', async () => {
  const a = armar();
  await abrir(a);
  const antes = a.cliente.grupos.length;
  await emitir(a, 'group-participants.update', { id: G1, action: 'add', participants: [jid(21), '100000000000077@lid'] });
  await a.r.avanzar(2500);
  assert.deepEqual(a.cliente.grupos.slice(antes).map((x) => [x.evento, x.participantes]), [['entro', [P(21)]]]);
});

test('un participante sin teléfono visible no se avisa; si Baileys puede averiguar su teléfono, sí', async () => {
  const a = armar();
  await abrir(a);
  const antes = a.cliente.grupos.length;
  const s = socket(a);
  await emitir(a, 'group-participants.update', { id: G1, action: 'add', participants: [{ id: '100000000000009@lid' }] });
  await a.r.avanzar(2500);
  assert.equal(a.cliente.grupos.length, antes, 'nada que avisar');
  assert.ok(a.lineas.some(([n, m]) => n === 'warn' && /sin teléfono visible/.test(m)));

  s.lidMapa['100000000000010@lid'] = `${P(30)}:0@s.whatsapp.net`;
  await emitir(a, 'group-participants.update', { id: G1, action: 'add', participants: [{ id: '100000000000010@lid' }] });
  await a.r.avanzar(2500);
  assert.deepEqual(a.cliente.grupos.slice(antes).map((x) => [x.evento, x.participantes]), [['entro', [P(30)]]]);
});

test('un grupo que no interesa se consulta una sola vez y sus avisos se ignoran', async () => {
  const a = armar();
  await abrir(a);
  const s = socket(a);
  const antes = a.cliente.grupos.length;
  /* Tres juntos, sin esperar a que el primero termine de averiguar. */
  for (let i = 0; i < 3; i++) s.ev.emit('group-participants.update', { id: G2, action: 'add', participants: [{ id: jid(40 + i) }] });
  await vaciar();
  await emitir(a, 'group-participants.update', { id: G2, action: 'add', participants: [{ id: jid(45) }] });
  await a.r.avanzar(3000);
  assert.equal(a.cliente.grupos.length, antes);
  assert.equal(s.llamadas.filter((x) => x === `meta:${G2}`).length, 1);
});

test('un aviso de un grupo que todavía no conocía y sí interesa: se mira el grupo entero', async () => {
  const a = armar();
  await abrir(a);
  const s = socket(a);
  s.grupos[G3] = { id: G3, subject: 'Taller 24/09', participants: [{ id: jid(50) }, { id: jid(51) }] };
  const antes = a.cliente.grupos.length;
  await emitir(a, 'group-participants.update', { id: G3, action: 'add', participants: [{ id: jid(51) }] });
  await a.r.avanzar(3000);
  /* La foto del grupo entero y, por las dudas, el aviso (si ya estaba en la foto, no cambia nada). */
  assert.deepEqual(
    a.cliente.grupos.slice(antes).map((x) => [x.evento, x.grupo.nombre, x.participantes]),
    [['foto', 'Taller 24/09', [P(50), P(51)]], ['entro', 'Taller 24/09', [P(51)]]],
  );
  assert.equal(a.lector.estado().grupos.length, 2);
});

test('un grupo nuevo (nos agregaron) que coincide se empieza a vigilar; uno que no, no', async () => {
  const a = armar();
  await abrir(a);
  const antes = a.cliente.grupos.length;
  await emitir(a, 'groups.upsert', [
    { id: G3, subject: 'Webinar 15/10', participants: [{ id: jid(60) }] },
    { id: '120363000000000009@g.us', subject: 'Amigos', participants: [{ id: jid(61) }] },
  ]);
  assert.deepEqual(a.cliente.grupos.slice(antes).map((x) => [x.evento, x.grupo.nombre]), [['foto', 'Webinar 15/10']]);
  assert.equal(a.lector.estado().grupos.length, 2);
});

test('si le cambian el nombre a un grupo y ahora coincide, se empieza a vigilar', async () => {
  const a = armar();
  await abrir(a);
  const s = socket(a);
  const antes = a.cliente.grupos.length;
  s.grupos[G2].subject = 'Webinar 09/10 - Grupo 2';
  await emitir(a, 'groups.update', [{ id: G2, subject: 'Webinar 09/10 - Grupo 2' }, { id: G1, announce: true }]);
  assert.deepEqual(a.cliente.grupos.slice(antes).map((x) => [x.evento, x.grupo.nombre]), [['foto', 'Webinar 09/10 - Grupo 2']]);
});

test('cada dos minutos un latido; cada seis horas la foto de nuevo', async () => {
  const a = armar();
  await abrir(a);
  const latidos = a.cliente.latidos.length;
  const fotos = a.cliente.grupos.length;
  await a.r.avanzar(5 * 60_000);
  assert.equal(a.cliente.latidos.length - latidos, 2, 'a los 2 y a los 4 minutos');
  assert.ok(a.cliente.latidos.slice(latidos).every((l) => l.conectado === true && l.grupos === 1));
  assert.equal(a.cliente.grupos.length, fotos, 'la foto no se repite antes de tiempo');
  await a.r.avanzar(6 * 3_600_000);
  assert.ok(a.cliente.grupos.length > fotos, 'a las 6 horas, otra foto por si se perdió un aviso');
  assert.ok(socket(a).llamadas.filter((x) => x === 'fetchAll').length >= 2);
});

test('con FOTO_CADA_HORAS=0 no hay control periódico', async () => {
  const a = armar({ config: { fotoCadaMs: 0 } });
  await abrir(a);
  const fotos = a.cliente.grupos.length;
  await a.r.avanzar(24 * 3_600_000);
  assert.equal(a.cliente.grupos.length, fotos);
});

test('se corta la conexión: lo avisa enseguida y reintenta con espera creciente, que se reinicia cuando la conexión aguantó', async () => {
  const a = armar();
  await abrir(a);
  const s1 = socket(a);
  s1.ev.emit('connection.update', cierre(408));
  await vaciar();
  assert.equal(a.lector.estado().conectado, false);
  assert.equal(a.cliente.latidos.at(-1).conectado, false, 'avisa que se cayó sin esperar al próximo latido');

  await a.r.avanzar(1999);
  assert.equal(a.b.sockets.length, 1, 'el primer reintento es a los 2 segundos');
  await a.r.avanzar(1);
  assert.equal(a.b.sockets.length, 2);

  socket(a).ev.emit('connection.update', cierre(408));
  await vaciar();
  await a.r.avanzar(3999);
  assert.equal(a.b.sockets.length, 2, 'el segundo, a los 4');
  await a.r.avanzar(1);
  assert.equal(a.b.sockets.length, 3);

  /* Vuelve y aguanta más de un minuto: la espera arranca de nuevo. */
  socket(a).ev.emit('connection.update', { connection: 'open' });
  await vaciar();
  assert.equal(a.lector.estado().conectado, true);
  await a.r.avanzar(61_000);
  socket(a).ev.emit('connection.update', cierre(428));
  await vaciar();
  await a.r.avanzar(2000);
  assert.equal(a.b.sockets.length, 4);
  /* El socket viejo ya no manda eventos: sólo importa el vigente. */
  const antes = a.cliente.grupos.length;
  a.b.sockets[0].ev.emit('group-participants.update', { id: G1, action: 'add', participants: [{ id: jid(70) }] });
  await a.r.avanzar(3000);
  assert.equal(a.cliente.grupos.length, antes);
});

test('«reiniciar» (515), que pasa después de escanear el QR, reconecta enseguida', async () => {
  const a = armar();
  await a.lector.iniciar();
  await vaciar();
  socket(a).ev.emit('connection.update', cierre(515));
  await vaciar();
  await a.r.avanzar(0);
  assert.equal(a.b.sockets.length, 2);
});

test('si nadie escanea y WhatsApp cierra al vencer los códigos, pide otros enseguida y sigue «esperando_qr», sin parpadear ni esperar cada vez más', async () => {
  const a = armar();
  await a.lector.iniciar();
  await vaciar();
  for (let vuelta = 1; vuelta <= 4; vuelta++) {
    await emitir(a, 'connection.update', { qr: `CODIGO-VUELTA-${vuelta}` });
    assert.equal(a.lector.estado().conexion, 'esperando_qr');
    /* Pasan los ~3 minutos y WhatsApp cierra la conexión (408, «se terminaron los códigos»). */
    await a.r.avanzar(170_000);
    const antes = a.b.sockets.length;
    await emitir(a, 'connection.update', cierre(408));
    assert.equal(a.lector.estado().conexion, 'esperando_qr', 'no pasa por «reconectando»: la pantalla no parpadea');
    await a.r.avanzar(1999);
    assert.equal(a.b.sockets.length, antes, 'la espera no crece');
    await a.r.avanzar(1);
    assert.equal(a.b.sockets.length, antes + 1, `vuelta ${vuelta}: abre una conexión nueva a los 2 segundos`);
  }
  await emitir(a, 'connection.update', { qr: 'CODIGO-FINAL' });
  const ultimo = a.cliente.latidos.at(-1);
  assert.deepEqual([ultimo.estado, textoDe(ultimo.qr)], ['esperando_qr', 'CODIGO-FINAL'], 'y el código nuevo sale enseguida');
  assert.equal(a.cliente.latidos.filter((x) => x.estado === 'reconectando').length, 1, 'sólo el del arranque');
  assert.ok(a.lineas.every(([n]) => n !== 'warn' && n !== 'error'), 'ni avisos ni errores: es lo esperable');
});

test('en cambio, si la conexión se corta sin que WhatsApp haya dado un código (por ejemplo, sin red), sí es una falla: «reconectando» y espera creciente', async () => {
  const a = armar();
  await a.lector.iniciar();
  await vaciar();
  await emitir(a, 'connection.update', { qr: 'CODIGO-1' });
  await emitir(a, 'connection.update', cierre(408));
  await a.r.avanzar(2000);
  assert.equal(a.b.sockets.length, 2);
  /* La conexión nueva se cae antes de dar un código. */
  await emitir(a, 'connection.update', cierre(408));
  assert.equal(a.lector.estado().conexion, 'reconectando', 'ahora sí');
  assert.equal(a.cliente.latidos.at(-1).estado, 'reconectando');
  await a.r.avanzar(3999);
  assert.equal(a.b.sockets.length, 2, 'esta vez espera 4 segundos');
  await a.r.avanzar(1);
  assert.equal(a.b.sockets.length, 3);
});

test('si WhatsApp cierra la sesión (401): aparta «auth» en «auth.vieja» y empieza una vinculación nueva, sin terminal', async () => {
  const a = armar();
  await abrir(a);
  const viejo = socket(a);
  await emitir(a, 'connection.update', cierre(401), viejo);
  assert.deepEqual(a.movidas, ['./auth-de-prueba'], 'la sesión cerrada se aparta');
  assert.equal(a.cliente.latidos.some((x) => x.estado === 'cerrado'), true, 'la app se entera de que se cerró');
  await a.r.avanzar(0);
  assert.equal(a.b.sockets.length, 2, 'y arranca otra conexión enseguida, ya sin llaves');
  /* La conexión nueva no tiene sesión: WhatsApp da un código y queda esperando que lo escaneen. */
  await emitir(a, 'connection.update', { qr: 'CODIGO-NUEVO-1' }, socket(a));
  const ultimo = a.cliente.latidos.at(-1);
  assert.deepEqual([ultimo.estado, textoDe(ultimo.qr)], ['esperando_qr', 'CODIGO-NUEVO-1']);
  assert.ok(a.lineas.some(([n, m]) => n === 'warn' && /auth\.vieja/.test(m)));
  /* Lo que el socket viejo diga después no pisa la carpeta nueva con llaves cerradas. */
  const guardadas = a.b.guardadas.length;
  viejo.ev.emit('creds.update', {});
  await vaciar();
  assert.equal(a.b.guardadas.length, guardadas);
  socket(a).ev.emit('creds.update', {});
  await vaciar();
  assert.equal(a.b.guardadas.length, guardadas + 1, 'el vigente sí guarda');
});

test('si la sesión nueva se cierra de nuevo enseguida, no se aparta otra vez (se perdería una vinculación a medias)', async () => {
  const a = armar();
  await abrir(a);
  await emitir(a, 'connection.update', cierre(401));
  await a.r.avanzar(0);
  await emitir(a, 'connection.update', cierre(401), socket(a));
  assert.equal(a.movidas.length, 1, 'una sola vez');
  assert.ok(a.lineas.some(([n, m]) => n === 'error' && /recién empezada/.test(m)));
  assert.equal(a.lector.estado().conexion, 'reconectando');
  await a.r.avanzar(5000);
  assert.ok(a.b.sockets.length >= 3, 'reintenta con espera creciente');
  /* Pasado un rato, una sesión que se cierra de verdad vuelve a apartarse. */
  await a.r.avanzar(120_000);
  await emitir(a, 'connection.update', { connection: 'open' }, socket(a));
  await emitir(a, 'connection.update', cierre(401), socket(a));
  assert.equal(a.movidas.length, 2);
});

test('si no se puede apartar la sesión vieja, queda «cerrado» y lo dice (no inventa nada)', async () => {
  const a = armar();
  await abrir(a);
  a.fallos.mover = true;
  await emitir(a, 'connection.update', cierre(401));
  await a.r.avanzar(60_000);
  assert.equal(a.b.sockets.length, 1);
  assert.equal(a.lector.estado().conexion, 'cerrado');
  assert.equal(a.cliente.latidos.at(-1).estado, 'cerrado');
  assert.ok(a.lineas.some(([n, m]) => n === 'error' && /No pude apartar la sesión vieja/.test(m)));
  await a.r.avanzar(30 * 60_000);
  assert.ok(a.lineas.some(([n, m]) => n === 'warn' && /sigue cerrada/.test(m)), 'y se acuerda de avisar en los registros');
});

test('si otra copia usa la misma sesión (440) tampoco insiste', async () => {
  const a = armar();
  await abrir(a);
  socket(a).ev.emit('connection.update', cierre(440));
  await vaciar();
  await a.r.avanzar(10 * 60_000);
  assert.equal(a.b.sockets.length, 1);
  assert.equal(a.cliente.latidos.at(-1).estado, 'cerrado');
  assert.equal(a.movidas.length, 0, 'no se toca la sesión: es buena, la usa otro');
  assert.ok(a.lineas.some(([n, m]) => n === 'error' && /otra copia/.test(m)));
});

test('una foto que no se pudo mandar se repite en el próximo latido, con la lista de ese momento', async () => {
  const a = armar();
  a.cliente.falla = true;
  await abrir(a);
  assert.deepEqual(a.lector.estado().sucios, [G1]);

  /* La app vuelve y, mientras tanto, entró alguien más al grupo. */
  a.cliente.falla = false;
  socket(a).grupos[G1].participants.push({ id: jid(80) });
  const antes = a.cliente.grupos.length;
  await a.r.avanzar(2 * 60_000);
  const reenviada = a.cliente.grupos.slice(antes);
  assert.equal(reenviada.length, 1);
  assert.deepEqual([reenviada[0].evento, reenviada[0].participantes.includes(P(80))], ['foto', true], 'con el que entró después, no con una lista vieja');
  assert.deepEqual(a.lector.estado().sucios, []);
  assert.ok(socket(a).llamadas.includes(`meta:${G1}`));
});

test('si la app está caída (el latido tampoco pasa), no se le pide la lista a WhatsApp una y otra vez', async () => {
  const a = armar();
  a.cliente.falla = true;
  a.cliente.fallaLatido = true;
  await abrir(a);
  const consultas = socket(a).llamadas.length;
  await a.r.avanzar(10 * 60_000);
  assert.equal(socket(a).llamadas.length, consultas);
  assert.deepEqual(a.lector.estado().sucios, [G1]);
});

test('un aviso que no se pudo mandar deja al grupo para repetir su foto', async () => {
  const a = armar();
  await abrir(a);
  a.cliente.falla = true;
  await emitir(a, 'group-participants.update', { id: G1, action: 'add', participants: [{ id: jid(90) }] });
  await a.r.avanzar(2500);
  assert.deepEqual(a.lector.estado().sucios, [G1]);
});

test('GRUPOS_REGEX que no coincide con nada: lo dice en los registros', async () => {
  const a = armar({ config: { gruposRegex: /nada-que-ver/i, gruposRegexTexto: 'nada-que-ver' } });
  await abrir(a);
  assert.equal(a.cliente.grupos.length, 0);
  assert.ok(a.lineas.some(([n, m]) => n === 'warn' && /GRUPOS_REGEX/.test(m)));
});

test('al detenerlo avisa que se apaga, cierra el socket y no deja nada andando', async () => {
  const a = armar();
  await abrir(a);
  await a.lector.detener();
  assert.equal(a.cliente.latidos.at(-1).conectado, false);
  assert.equal(socket(a).terminado, true);
  assert.equal(a.r.activos(), 0, 'sin temporizadores sueltos');
  const n = a.cliente.latidos.length;
  await a.r.avanzar(60 * 60_000);
  assert.equal(a.cliente.latidos.length, n);
});

test('en los registros no hay teléfonos ni ids de WhatsApp, pase lo que pase', async () => {
  const a = armar();
  await abrir(a);
  const s = socket(a);
  await emitir(a, 'group-participants.update', { id: G1, action: 'add', participants: [{ id: jid(11) }, { id: '100000000000009@lid' }] });
  await emitir(a, 'group-participants.update', { id: G1, action: 'remove', participants: [{ id: jid(1) }] });
  await a.r.avanzar(3000);
  await emitir(a, 'connection.update', cierre(408), s);
  await a.r.avanzar(10_000);
  await emitir(a, 'connection.update', cierre(401));
  await a.r.avanzar(5 * 60_000);
  assert.ok(a.lineas.length > 5);
  for (const [, m] of a.lineas) assert.ok(!/\d{7,}/.test(m), `un registro lleva un número largo: ${m}`);
});

/* ---------- Lo que salió de la revisión de seguridad del servicio (07/10) ---------- */

/* Cuánto tarda en abrirse el próximo socket (de a medio segundo) desde que se programó la reconexión. */
async function cuantoTardaElProximoSocket(a, antes, { paso = 500, tope = 400_000 } = {}) {
  await a.r.avanzar(0);
  let ms = 0;
  while (a.b.sockets.length === antes && ms < tope) { await a.r.avanzar(paso); ms += paso; }
  return ms;
}

test('la foto de cada grupo lleva la hora en que se pidió la lista, no la de cuando se manda: quien entra en el medio no se pierde ni queda al revés', async () => {
  const grupos = {
    [G1]: { id: G1, subject: 'Taller 1', participants: [{ id: jid(1) }] },
    [G2]: { id: G2, subject: 'Taller 2', participants: [{ id: jid(2) }] },
    [G3]: { id: G3, subject: 'Taller 3', participants: [{ id: jid(3) }] },
  };
  const a = armar({ grupos, pausaAvanza: true });
  await a.lector.iniciar();
  await vaciar();
  const s = socket(a);
  let pedida = null;
  const original = s.groupFetchAllParticipating;
  s.groupFetchAllParticipating = async () => { pedida = a.r.ahora().toISOString(); return original.call(s); };
  /* Cada pedido a la app «tarda» 1,5 s (y cada pausa entre grupos, 0,4 s), como pasa en la realidad; y justo después de
     mandar el primero, entra alguien al tercer grupo. */
  let entro = false;
  a.cliente.alEnviar = () => {
    a.r.saltar(1500);
    if (!entro) { entro = true; s.ev.emit('group-participants.update', { id: G3, action: 'add', participants: [{ id: jid(33) }] }); }
  };
  await emitir(a, 'connection.update', { connection: 'open' });
  await a.r.avanzar(3000);

  const fotos = a.cliente.grupos.filter((x) => x.evento === 'foto');
  assert.equal(fotos.length, 3);
  assert.ok(pedida);
  assert.deepEqual(fotos.map((f) => f.en), [pedida, pedida, pedida], 'las tres, con la hora de cuando se pidió la lista');
  const aviso = a.cliente.grupos.find((x) => x.evento === 'entro');
  assert.ok(aviso, 'el que entró en el medio se avisa');
  assert.ok(aviso.en > fotos[2].en, 'y su hora es posterior a la de la foto de su grupo (que no lo trae): la app lo aplica en vez de descartarlo');
});

test('un grupo que se mira entero porque no lo conocíamos también se fecha con la hora del pedido', async () => {
  const a = armar({ pausaAvanza: true });
  await abrir(a);
  const s = socket(a);
  s.grupos[G3] = { id: G3, subject: 'Taller 24/09', participants: [{ id: jid(50) }] };
  let pedida = null;
  const original = s.groupMetadata;
  s.groupMetadata = async (id) => { pedida = a.r.ahora().toISOString(); a.r.saltar(3000); return original.call(s, id); };
  const antes = a.cliente.grupos.length;
  await emitir(a, 'group-participants.update', { id: G3, action: 'add', participants: [{ id: jid(51) }] });
  const foto = a.cliente.grupos.slice(antes).find((x) => x.evento === 'foto');
  assert.equal(foto.en, pedida, 'la hora de antes de pedirlo, no la de cuando WhatsApp contestó');
});

test('una conexión que abre y se cae a los pocos segundos, una y otra vez, no reintenta a ritmo de segundos: la espera sigue creciendo', async () => {
  const a = armar();
  await abrir(a);
  const esperas = [];
  for (let vuelta = 1; vuelta <= 4; vuelta++) {
    await a.r.avanzar(5000);                                   // aguanta 5 segundos…
    const antes = a.b.sockets.length;
    await emitir(a, 'connection.update', cierre(428));         // …y se cae
    esperas.push(await cuantoTardaElProximoSocket(a, antes));
    await emitir(a, 'connection.update', { connection: 'open' });   // el nuevo abre otra vez
  }
  assert.deepEqual(esperas, [2000, 4000, 8000, 16000]);
  assert.ok(a.lineas.filter(([, m]) => /Vuelvo a intentar/.test(m)).length >= 4);

  /* Cuando por fin aguanta más de un minuto, la próxima caída vuelve a empezar desde dos segundos. */
  await a.r.avanzar(61_000);
  const antes = a.b.sockets.length;
  await emitir(a, 'connection.update', cierre(428));
  assert.equal(await cuantoTardaElProximoSocket(a, antes), 2000);
});

test('lo mismo si WhatsApp da un código y la conexión se corta al instante, una y otra vez', async () => {
  const a = armar();
  await a.lector.iniciar();
  await vaciar();
  const esperas = [];
  for (let vuelta = 1; vuelta <= 4; vuelta++) {
    await emitir(a, 'connection.update', { qr: `CODIGO-${vuelta}` });
    const antes = a.b.sockets.length;
    await emitir(a, 'connection.update', cierre(408));
    esperas.push(await cuantoTardaElProximoSocket(a, antes));
  }
  assert.deepEqual(esperas, [2000, 4000, 8000, 16000], 'no se queda en dos segundos');
});

test('«reiniciar» (515) una y otra vez: las primeras veces reconecta casi enseguida y después lo trata como una falla, con espera creciente', async () => {
  const a = armar();
  await a.lector.iniciar();
  await vaciar();
  const esperas = [];
  for (let i = 0; i < 5; i++) {
    const antes = a.b.sockets.length;
    await emitir(a, 'connection.update', cierre(515));
    esperas.push(await cuantoTardaElProximoSocket(a, antes));
  }
  assert.deepEqual(esperas, [0, 1000, 3000, 2000, 4000]);
  assert.ok(a.lineas.some(([n, m]) => n === 'warn' && /sigue pidiendo reiniciar/.test(m)));
  assert.equal(a.lineas.filter(([n, m]) => n === 'warn' && /Se cortó la conexión/.test(m)).length, 2, 'los reinicios normales no son avisos');
});

test('un 515 después de que la conexión aguantó es un reinicio normal otra vez (la cuenta empieza de nuevo)', async () => {
  const a = armar();
  await abrir(a);
  for (let i = 0; i < 3; i++) {
    const antes = a.b.sockets.length;
    await emitir(a, 'connection.update', cierre(515));
    await cuantoTardaElProximoSocket(a, antes);
  }
  await emitir(a, 'connection.update', { connection: 'open' });
  await a.r.avanzar(61_000);
  const antes = a.b.sockets.length;
  await emitir(a, 'connection.update', cierre(515));
  assert.equal(await cuantoTardaElProximoSocket(a, antes), 0);
});

test('la versión de WhatsApp Web se pide una vez y se reutiliza, no en cada reconexión', async () => {
  const a = armar();
  let pedidos = 0;
  a.b.fetchLatestBaileysVersion = async () => { pedidos++; return { version: [2, 3000, 7] }; };
  await abrir(a);
  for (let i = 0; i < 3; i++) {
    await emitir(a, 'connection.update', cierre(408));
    await a.r.avanzar(300_000);
  }
  assert.equal(a.b.sockets.length, 4);
  assert.equal(pedidos, 1, 'cuatro conexiones, una sola consulta');
  assert.deepEqual(socket(a).config.version, [2, 3000, 7]);
  /* Pasadas las seis horas se vuelve a pedir; y sin red queda la última que se supo. */
  await a.r.avanzar(7 * 3_600_000);
  a.b.fetchLatestBaileysVersion = async () => { pedidos++; throw new Error('sin red'); };
  await emitir(a, 'connection.update', cierre(408));
  await a.r.avanzar(300_000);
  assert.equal(pedidos, 2);
  assert.deepEqual(socket(a).config.version, [2, 3000, 7]);
});

test('un grupo que ya no existe para el número deja de consultarse en cada latido', async () => {
  const a = armar();
  a.cliente.falla = true;
  await abrir(a);
  assert.deepEqual(a.lector.estado().sucios, [G1]);

  /* La app vuelve, pero el grupo ya no está (el número salió, lo sacaron o lo borraron). */
  a.cliente.falla = false;
  delete socket(a).grupos[G1];
  const consultas = () => socket(a).llamadas.filter((x) => x === `meta:${G1}`).length;
  await a.r.avanzar(2 * 60_000);
  assert.equal(consultas(), 1, 'una sola consulta: WhatsApp dice que no está');
  assert.deepEqual(a.lector.estado().sucios, []);
  assert.deepEqual(a.lector.estado().grupos, [], 'y ya no figura entre los que vigila');
  await a.r.avanzar(60 * 60_000);
  assert.equal(consultas(), 1, 'no vuelve a preguntar por él');
});

test('lo mismo si le cambiaron el nombre y ya no coincide con GRUPOS_REGEX', async () => {
  const a = armar();
  a.cliente.falla = true;
  await abrir(a);
  a.cliente.falla = false;
  socket(a).grupos[G1].subject = 'Familia';
  await a.r.avanzar(2 * 60_000);
  assert.deepEqual(a.lector.estado().sucios, []);
  const consultas = socket(a).llamadas.filter((x) => x === `meta:${G1}`).length;
  await a.r.avanzar(60 * 60_000);
  assert.equal(socket(a).llamadas.filter((x) => x === `meta:${G1}`).length, consultas);
});

test('y si en el control de las seis horas el grupo sucio ya no figura en la lista, también se suelta (sin preguntar)', async () => {
  const a = armar();
  a.cliente.falla = true;
  await abrir(a);
  assert.deepEqual(a.lector.estado().sucios, [G1]);
  delete socket(a).grupos[G1];
  await a.lector.tomarFotos('prueba');
  assert.deepEqual(a.lector.estado().sucios, []);
  assert.equal(socket(a).llamadas.includes(`meta:${G1}`), false);
});

test('403: WhatsApp rechaza el número; no se sigue insistiendo y queda «cerrado» con un aviso claro', async () => {
  const a = armar();
  await abrir(a);
  await emitir(a, 'connection.update', cierre(403));
  await a.r.avanzar(60 * 60_000);
  assert.equal(a.b.sockets.length, 1, 'no abre más conexiones');
  assert.equal(a.lector.estado().conexion, 'cerrado');
  assert.equal(a.cliente.latidos.at(-1).estado, 'cerrado');
  assert.equal(a.movidas.length, 0, 'y no toca la sesión');
  assert.ok(a.lineas.some(([n, m]) => n === 'error' && /403/.test(m) && /bloqueado/.test(m)));
});

test('sesión rota (500 o 411) tres veces seguidas: se empieza una vinculación nueva; si entre medio la conexión aguantó, la cuenta vuelve a cero', async () => {
  const a = armar();
  await abrir(a);
  for (const codigo of [500, 411]) {
    await emitir(a, 'connection.update', cierre(codigo));
    await a.r.avanzar(300_000);
  }
  assert.equal(a.movidas.length, 0, 'con dos todavía no');
  /* Esta vez la conexión aguanta un rato: ya no son «seguidas». */
  await emitir(a, 'connection.update', { connection: 'open' });
  await a.r.avanzar(61_000);
  await emitir(a, 'connection.update', cierre(500));
  await a.r.avanzar(500_000);
  assert.equal(a.movidas.length, 0);

  /* Dos más sin aguantar, y la tercera seguida, ya pasados los 15 minutos de la primera. */
  await emitir(a, 'connection.update', cierre(411));
  await a.r.avanzar(500_000);
  await emitir(a, 'connection.update', cierre(500));
  assert.deepEqual(a.movidas, ['./auth-de-prueba'], 'aparta la sesión que no sirve');
  assert.ok(a.lineas.some(([n, m]) => n === 'warn' && /3 veces seguidas/.test(m)));
  await a.r.avanzar(0);
  await emitir(a, 'connection.update', { qr: 'CODIGO-NUEVO' }, socket(a));
  assert.equal(a.lector.estado().conexion, 'esperando_qr', 'y queda esperando que lo escaneen');
});

test('una caída de WhatsApp (500 tres veces en menos de un minuto, como el 14/12) NO aparta la sesión: reintenta y se recupera sola', async () => {
  const a = armar();
  await abrir(a);
  await emitir(a, 'connection.update', cierre(503));
  await a.r.avanzar(9_000);
  await emitir(a, 'connection.update', cierre(500));
  await a.r.avanzar(24_000);
  await emitir(a, 'connection.update', cierre(500));
  await a.r.avanzar(30_000);
  await emitir(a, 'connection.update', cierre(500));
  assert.equal(a.movidas.length, 0, 'tres 500 en menos de un minuto no tiran la sesión');
  assert.ok(!a.lineas.some(([, m]) => /auth\.vieja/.test(m)), 'ni lo anuncia');
  assert.ok(a.lineas.some(([n, m]) => n === 'warn' && /Se cortó la conexión con WhatsApp \(código 500\)/.test(m)), 'lo trata como un corte común');
  assert.equal(a.lector.estado().conexion, 'reconectando');
  /* Se pasa la caída: vuelve a abrir con la misma sesión, sin QR de por medio. */
  await a.r.avanzar(300_000);
  await emitir(a, 'connection.update', { connection: 'open' });
  assert.equal(a.lector.estado().conexion, 'conectado');
  assert.equal(a.movidas.length, 0);
});

test('al apagarlo con la app sin contestar, no espera más de unos segundos y cierra el socket', async () => {
  const a = armar();
  await abrir(a);
  a.cliente.enviarGrupo = () => new Promise(() => {});
  a.cliente.enviarLatido = () => new Promise(() => {});
  await emitir(a, 'group-participants.update', { id: G1, action: 'add', participants: [{ id: jid(11) }] });
  let termino = false;
  void a.lector.detener().then(() => { termino = true; });
  await vaciar();
  assert.equal(termino, false, 'espera un poco a ver si la app contesta');
  await a.r.avanzar(9000);
  assert.equal(termino, false);
  await a.r.avanzar(11_000);
  assert.equal(termino, true, 'pero no para siempre (systemd mata a los 30 segundos)');
  assert.equal(socket(a).terminado, true);
  assert.equal(a.r.activos(), 0, 'sin temporizadores sueltos');
});

test('la carpeta de la sesión se prepara antes de usarla en cada conexión, también después de apartar la vieja', async () => {
  const a = armar();
  await abrir(a);
  assert.deepEqual(a.b.orden.slice(0, 2), ['preparar', 'baileys:sesion'], 'primero la carpeta, después Baileys');
  await emitir(a, 'connection.update', cierre(401));
  await a.r.avanzar(0);
  assert.deepEqual(a.preparadas, ['./auth-de-prueba', './auth-de-prueba']);
  assert.deepEqual(a.b.orden.slice(-2), ['preparar', 'baileys:sesion']);
});

test('si la app no aplica una foto o un aviso porque ya tenía algo más nuevo, el lector lo cuenta en los registros (no lo da por hecho) y no lo reintenta', async () => {
  const a = armar();
  a.cliente.respuesta = { ignorada: 'Eso ya está en la última foto del grupo.' };
  await abrir(a);
  assert.ok(a.lineas.some(([n, m]) => n === 'info' && /la app no aplicó la foto/.test(m)));
  assert.deepEqual(a.lector.estado().sucios, [], 'no es una falla');
  await emitir(a, 'group-participants.update', { id: G1, action: 'add', participants: [{ id: jid(11) }] });
  await a.r.avanzar(2500);
  assert.ok(a.lineas.some(([n, m]) => n === 'info' && /la app no aplicó el aviso/.test(m)));
  assert.deepEqual(a.lector.estado().sucios, []);
});
