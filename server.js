// Servidor de descargas H-MRT-HUB: la app manda el link, aqui se
// descarga con yt-dlp y se devuelve el archivo. Sin anuncios.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const crypto = require('crypto');
const YTDLP = 'yt-dlp';
const FILES = path.join(__dirname, 'files');
fs.mkdirSync(FILES, { recursive: true });

function sendJson(res, obj) {
  const b = JSON.stringify(obj);
  res.writeHead(200, { 'Content-Type': 'application/json', 'X-Content-Type-Options':'nosniff', 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer' });
  res.end(b);
}

// TeleBots: catalogo + anuncio desde el servidor (editar aqui y desplegar)
const TELEBOTS = {
  "ok": true,
  "app": "TeleBots",
  "version": "2.7",
  "anuncio": "Próximamente los bots de la empresa ✈",
  "mantenimiento": true,
  "mensajeMantenimiento": "TeleBots esta apagado. Usa la nueva app VEXEL.",
  "bots": [],
  "canales": []
};

// Keys de TeleBots: solo se guarda el HASH, nunca la key en texto
// (despues se generan desde el panel guardando su hash)
const KEYS = [
  { hash: '3fe8dd9e6603b8bf84a382dbf124192f808e427635600b7e64a2a3681fab3b20', activa: true, nota: 'key inicial' },
];
const INTEGRIDAD_ESPERADA = '3ab0c27da6032111bd18b7e396a1754dbc663546943c710d9689a26df9b55ce6'; // solo el APK original sin modificar
const SECRET = process.env.TELEBOTS_SECRET || crypto.randomBytes(32).toString('hex');
const intentos = new Map(); // ip -> {fallos, hasta}

function hashKey(k) {
  return crypto.createHash('sha256').update(String(k || '').trim().toLowerCase()).digest('hex');
}
function buscarKey(k) {
  const h = Buffer.from(hashKey(k));
  const inicial = KEYS.find(x => x.activa && x.hash.length === h.length &&
    crypto.timingSafeEqual(Buffer.from(x.hash), h));
  if (inicial) return inicial;
  const gen = (typeof KEYS_GENERADAS !== 'undefined' ? KEYS_GENERADAS : []).find(x =>
    x.activa && (!x.expira || x.expira > Date.now()) &&
    x.hash.length === h.length && crypto.timingSafeEqual(Buffer.from(x.hash), h));
  if (gen) { gen.usos = (gen.usos || 0) + 1; return gen; }
  return null;
}
function crearToken(keyHash) {
  const payload = Buffer.from(JSON.stringify({
    k: keyHash.slice(0, 16),
    exp: Date.now() + 24 * 60 * 60 * 1000,
  })).toString('base64url');
  const firma = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  return payload + '.' + firma;
}
function verificarToken(token) {
  try {
    const [payload, firma] = String(token || '').split('.');
    if (!payload || !firma) return false;
    const esperada = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
    if (firma.length !== esperada.length ||
        !crypto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) return false;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!data.exp || data.exp < Date.now()) return false;
    return KEYS.some(x => x.activa && x.hash.slice(0, 16) === data.k);
  } catch { return false; }
}
function ipDe(req) {
  return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '?').split(',')[0].trim();
}

// ===== VEXEL: bots de WhatsApp, Telegram y Discord =====
const INTEGRIDAD_VEXEL_ANTERIOR = '6e6ebf018b21268f38bff9a9d59a88167f29195b80245113c313a59d9597b28e';
const INTEGRIDAD_VEXEL = '26bbf869f17e90d4ce9002e54df2990aa554c03f37c0ec1ad698c267b61c7092';
const INTEGRIDAD_VEXEL_ADMIN = 'be068ee59b586ff97bd2a0701a78c67886cfcfa8f870f7094600ff9e55dfde15';
const ADMIN_KEY_HASH = '22215993f640132c912e31dfcbe9ed7a14585d308465cec1acdc9b2667960245';
let VEXEL_BOTS = [
  { id:'wa-besti', red:'whatsapp', nombre:'Besti', usuario:'Bot personal', descripcion:'Tu bot personal en tu mismo numero: IA, descargas, view-once y mas.', tipo:'free', estado:'aprobado', emoji:'🐺', link:'' },
  { id:'wa-chuni', red:'whatsapp', nombre:'CHUNI', usuario:'Bot premium', descripcion:'Bot de grupos premium: moderacion, descargas, IA y funciones.', tipo:'paga', estado:'aprobado', emoji:'👑', link:'' },
  { id:'wa-publico', red:'whatsapp', nombre:'Bot Publico', usuario:'Gratis para todos', descripcion:'Crea tu propio bot de WhatsApp gratis desde la pagina.', tipo:'free', estado:'aprobado', emoji:'🤖', link:'https://hmbs.dpdns.org' },
  { id:'tg-1', red:'telegram', nombre:'Bot de Telegram 1', usuario:'@empresa', descripcion:'Bot de Telegram de la empresa, proximamente.', tipo:'free', estado:'aprobado', emoji:'✈️', link:'' },
  { id:'tg-2', red:'telegram', nombre:'Bot de Telegram 2', usuario:'@empresa', descripcion:'Bot premium de Telegram de la empresa, proximamente.', tipo:'paga', estado:'aprobado', emoji:'💎', link:'' },
];
let VEXEL_VINCULOS = [];
let VEXEL_CHAT = [];
let KEYS_GENERADAS = [];
let VEXEL_ACTUALIZACION = {
  clientes: { version:'1.5', url:'https://muse.ai/files/1483087384880150/1849025266248893/6vhr4vvo3q87pwmjis7b14nk/VEXEL.apk', notas:'Ya no se puede subir bots desde la app de clientes' },
  admin: { version:'1.3', url:'https://muse.ai/files/1483087384880150/1463230805523110/sw01c4fr3kawuyaf738qe9sd/VEXEL-ADMIN.apk', notas:'Logos nuevos, imagenes y actualizaciones desde el servidor' }
};
let VEXEL_IMAGENES = { logo:'https://raw.githubusercontent.com/mrt79128-dot/hmrt-music-server/main/logo-vexel.png', logoAdmin:'https://raw.githubusercontent.com/mrt79128-dot/hmrt-music-server/main/logo-vexel-admin.png', whatsapp:'', telegram:'', discord:'', banner:'' }; // {id,prefijo,hash,creada,expira,nota,activa,usos}
let VEXEL_SOPORTE = [];
function vexelPublico() {
  const conteo = { whatsapp:0, telegram:0, discord:0, free:0, paga:0, total:VEXEL_BOTS.filter(b => b.estado !== 'pendiente').length };
  for (const b of VEXEL_BOTS) { if (b.estado === 'pendiente') continue; if (conteo[b.red] !== undefined) conteo[b.red]++; conteo[b.tipo === 'paga' ? 'paga' : 'free']++; }
  return { ok:true, app:'VEXEL', version:'1.5', anuncio:'Bots de WhatsApp, Telegram y Discord en un solo lugar',
    mantenimiento:false, conteo, imagenes: VEXEL_IMAGENES, actualizacion: VEXEL_ACTUALIZACION };
}
function leerBody(req, cb) {
  let body=''; req.on('data',c=>{ body+=c; if (body.length > 20000) req.destroy(); });
  req.on('end',()=>{ let d={}; try{d=JSON.parse(body);}catch{} cb(d); });
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/ping') return sendJson(res, { ok: true, app: 'H-MRT MUSIC server' });
  if (req.method === 'POST' && req.url === '/verificar-key') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      const ip = ipDe(req);
      const reg = intentos.get(ip);
      if (reg && reg.hasta > Date.now()) {
        return sendJson(res, { ok: false, bloqueado: true,
          mensaje: 'Demasiados intentos, espera unos minutos' });
      }
      let data = {};
      try { data = JSON.parse(body); } catch {}
      if (data.integridad !== INTEGRIDAD_ESPERADA) {
        return sendJson(res, { ok: false, mensaje: 'Version vieja o app modificada, actualiza TeleBots' });
      }
      const found = buscarKey(data.key);
      // respuesta con pausa para frenar fuerza bruta
      setTimeout(() => {
        if (found) {
          intentos.delete(ip);
          return sendJson(res, { ok: true, token: crearToken(found.hash),
            mensaje: 'Key valida, bienvenido a TeleBots' });
        }
        const r = intentos.get(ip) || { fallos: 0, hasta: 0 };
        r.fallos += 1;
        if (r.fallos >= 8) { r.hasta = Date.now() + 10 * 60 * 1000; r.fallos = 0; }
        intentos.set(ip, r);
        return sendJson(res, { ok: false, mensaje: 'Key invalida o desactivada' });
      }, 700);
    });
    return;
  }
  if (req.method === 'GET' && (req.url === '/telebots' || req.url.startsWith('/telebots?'))) {
    // Publico: solo anuncio/version/mantenimiento, el catalogo va con token
    const { bots, canales, ...publico } = TELEBOTS;
    return sendJson(res, { ...publico, bots: [], canales: [] });
  }
  if (req.method === 'POST' && req.url === '/telebots') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      let data = {};
      try { data = JSON.parse(body); } catch {}
      if (data.integridad !== INTEGRIDAD_ESPERADA) {
        return sendJson(res, { ok: false, mensaje: 'Version vieja o app modificada, actualiza TeleBots' });
      }
      const found = data.token && verificarToken(data.token)
        ? true : (data.key ? buscarKey(data.key) : null);
      if (!found) return sendJson(res, { ok: false, mensaje: 'Key o token invalido' });
      return sendJson(res, TELEBOTS);
    });
    return;
  }

  if (req.method === 'GET' && (req.url === '/vexel' || req.url.startsWith('/vexel?'))) {
    return sendJson(res, vexelPublico());
  }

  if (req.method === 'POST' && req.url.startsWith('/vexel/admin/')) {
    return leerBody(req, (data) => {
      if (data.integridad !== INTEGRIDAD_VEXEL_ADMIN) {
        return sendJson(res, { ok:false, mensaje:'App de admin modificada o version vieja' });
      }
      if (req.url === '/vexel/admin/verificar-key') {
        const ip = ipDe(req);
        const reg = intentos.get(ip);
        if (reg && reg.hasta > Date.now()) return sendJson(res, { ok:false, mensaje:'Demasiados intentos, espera unos minutos' });
        const okAdmin = hashKey(data.key) === ADMIN_KEY_HASH;
        return setTimeout(() => {
          if (okAdmin) { intentos.delete(ip);
            return sendJson(res, { ok:true, token:crearToken(ADMIN_KEY_HASH), mensaje:'Bienvenido admin' }); }
          const r = intentos.get(ip) || { fallos:0, hasta:0 };
          r.fallos += 1;
          if (r.fallos >= 8) { r.hasta = Date.now() + 10*60*1000; r.fallos = 0; }
          intentos.set(ip, r);
          return sendJson(res, { ok:false, mensaje:'Key de admin invalida' });
        }, 700);
      }
      // token admin: payload k = primeros 16 del hash admin
      let esAdmin = false;
      try {
        const payload = JSON.parse(Buffer.from(String(data.token || '').split('.')[0], 'base64url').toString());
        esAdmin = verificarToken(data.token) || payload.k === ADMIN_KEY_HASH.slice(0, 16);
        // verificarToken revisa KEYS de clientes; para admin validamos firma+exp aqui
        const [p, firma] = String(data.token || '').split('.');
        const esperada = crypto.createHmac('sha256', SECRET).update(p || '').digest('base64url');
        esAdmin = !!p && firma === esperada && payload.exp > Date.now() && payload.k === ADMIN_KEY_HASH.slice(0, 16);
      } catch { esAdmin = false; }
      if (!esAdmin) return sendJson(res, { ok:false, mensaje:'Token de admin invalido' });
      if (req.url === '/vexel/admin/resumen') {
        return sendJson(res, { ok:true, conteo: vexelPublico().conteo,
          vinculos: VEXEL_VINCULOS.length,
          pendientes: VEXEL_VINCULOS.filter(v => v.estado === 'pendiente').length,
          soporteAbiertos: VEXEL_SOPORTE.filter(t => t.estado === 'abierto').length,
          mensajesChat: VEXEL_CHAT.length });
      }
      if (req.url === '/vexel/admin/vinculos') {
        return sendJson(res, { ok:true, vinculos: [...VEXEL_VINCULOS].reverse() });
      }
      if (req.url === '/vexel/admin/vinculo-estado') {
        const v = VEXEL_VINCULOS.find(x => x.id === data.id);
        if (!v) return sendJson(res, { ok:false, mensaje:'No existe' });
        v.estado = ['pendiente','vinculado','rechazado'].includes(data.estado) ? data.estado : v.estado;
        return sendJson(res, { ok:true, mensaje:'Estado actualizado' });
      }
      if (req.url === '/vexel/admin/bots') {
        return sendJson(res, { ok:true, bots: VEXEL_BOTS, conteo: vexelPublico().conteo });
      }
      if (req.url === '/vexel/admin/bot-borrar') {
        const antes = VEXEL_BOTS.length;
        VEXEL_BOTS = VEXEL_BOTS.filter(b => b.id !== data.id);
        return sendJson(res, { ok: VEXEL_BOTS.length < antes, mensaje:'Bot borrado' });
      }
      if (req.url === '/vexel/admin/bot-tipo') {
        const b = VEXEL_BOTS.find(x => x.id === data.id);
        if (!b) return sendJson(res, { ok:false, mensaje:'No existe' });
        b.tipo = b.tipo === 'paga' ? 'free' : 'paga';
        return sendJson(res, { ok:true, mensaje:'Ahora es ' + b.tipo, bot:b });
      }
      if (req.url === '/vexel/admin/soporte') {
        return sendJson(res, { ok:true, soporte: [...VEXEL_SOPORTE].reverse() });
      }
      if (req.url === '/vexel/admin/soporte-responder') {
        const t = VEXEL_SOPORTE.find(x => x.id === data.id);
        if (!t) return sendJson(res, { ok:false, mensaje:'No existe' });
        t.respuesta = String(data.respuesta || '').slice(0, 500);
        t.estado = data.cerrar ? 'cerrado' : 'respondido';
        return sendJson(res, { ok:true, mensaje:'Respuesta guardada' });
      }
      if (req.url === '/vexel/admin/chat') {
        return sendJson(res, { ok:true, chat: VEXEL_CHAT.slice(-80) });
      }
      if (req.url === '/vexel/admin/chat-borrar') {
        VEXEL_CHAT = VEXEL_CHAT.filter(m => m.id !== data.id);
        return sendJson(res, { ok:true, mensaje:'Mensaje borrado' });
      }
      if (req.url === '/vexel/admin/chat-enviar') {
        const mensaje = String(data.mensaje || '').trim().slice(0, 300);
        if (!mensaje) return sendJson(res, { ok:false, mensaje:'Mensaje vacio' });
        VEXEL_CHAT.push({ id:'msg-' + Date.now(), nombre:'👑 ADMIN', mensaje, fecha: Date.now() });
        return sendJson(res, { ok:true, mensaje:'Enviado', chat: VEXEL_CHAT.slice(-80) });
      }
      if (req.url === '/vexel/admin/generar-key') {
        const prefijo = String(data.prefijo || 'VEXEL').trim().toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0, 12) || 'VEXEL';
        const dias = Number(data.dias);
        const expira = (!dias || dias <= 0) ? null : Date.now() + Math.min(dias, 3650) * 24*60*60*1000;
        const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const parte = () => Array.from({length:4}, () => abc[crypto.randomInt(abc.length)]).join('');
        const key = prefijo + '-' + parte() + '-' + parte();
        const registro = { id:'key-' + Date.now(), prefijo, hash: hashKey(key),
          creada: Date.now(), expira, nota: String(data.nota || '').trim().slice(0, 60),
          activa: true, usos: 0 };
        KEYS_GENERADAS.push(registro);
        return sendJson(res, { ok:true, mensaje:'Key generada', key,
          expira, prefijo, nota: registro.nota });
      }
      if (req.url === '/vexel/admin/keys') {
        return sendJson(res, { ok:true, keys: [...KEYS_GENERADAS].reverse().map(k => ({
          id:k.id, prefijo:k.prefijo, creada:k.creada, expira:k.expira,
          nota:k.nota, activa:k.activa, usos:k.usos || 0,
          vencida: !!(k.expira && k.expira < Date.now()) })) });
      }
      if (req.url === '/vexel/admin/key-revocar') {
        const k = KEYS_GENERADAS.find(x => x.id === data.id);
        if (!k) return sendJson(res, { ok:false, mensaje:'No existe' });
        k.activa = false;
        return sendJson(res, { ok:true, mensaje:'Key revocada' });
      }
      if (req.url === '/vexel/admin/key-extender') {
        const k = KEYS_GENERADAS.find(x => x.id === data.id);
        if (!k) return sendJson(res, { ok:false, mensaje:'No existe' });
        const dias = Math.max(1, Math.min(Number(data.dias) || 7, 3650));
        k.expira = Math.max(Date.now(), k.expira || Date.now()) + dias * 24*60*60*1000;
        k.activa = true;
        return sendJson(res, { ok:true, mensaje:'Key extendida ' + dias + ' dias', expira:k.expira });
      }
      if (req.url === '/vexel/admin/bot-aprobar') {
        const b = VEXEL_BOTS.find(x => x.id === data.id);
        if (!b) return sendJson(res, { ok:false, mensaje:'No existe' });
        b.estado = 'aprobado';
        return sendJson(res, { ok:true, mensaje:'Bot aprobado y publicado' });
      }
      if (req.url === '/vexel/admin/imagenes') {
        for (const campo of ['logo','logoAdmin','whatsapp','telegram','discord','banner']) {
          if (data[campo] !== undefined) {
            const url = String(data[campo] || '').trim().slice(0, 500);
            VEXEL_IMAGENES[campo] = /^https:\/\//i.test(url) ? url : '';
          }
        }
        return sendJson(res, { ok:true, mensaje:'Imagenes actualizadas', imagenes: VEXEL_IMAGENES });
      }
      if (req.url === '/vexel/admin/actualizacion') {
        for (const app of ['clientes','admin']) {
          const d = data[app];
          if (d && typeof d === 'object') {
            if (d.version !== undefined) VEXEL_ACTUALIZACION[app].version = String(d.version).trim().slice(0,20);
            if (d.url !== undefined) {
              const url = String(d.url || '').trim().slice(0,500);
              VEXEL_ACTUALIZACION[app].url = /^https:\/\//i.test(url) ? url : '';
            }
            if (d.notas !== undefined) VEXEL_ACTUALIZACION[app].notas = String(d.notas).trim().slice(0,200);
          }
        }
        return sendJson(res, { ok:true, mensaje:'Actualizacion guardada', actualizacion: VEXEL_ACTUALIZACION });
      }
      return sendJson(res, { ok:false, mensaje:'Ruta admin no existe' });
    });
  }
  if (req.method === 'POST' && req.url.startsWith('/vexel/')) {
    return leerBody(req, (data) => {
      const ipRL = ipDe(req);
      const ahoraRL = Date.now();
      const regRL = intentos.get('rl:' + ipRL) || { fallos:0, hasta:0 };
      if (regRL.hasta < ahoraRL) { regRL.fallos = 0; regRL.hasta = ahoraRL + 10*60*1000; }
      regRL.fallos += 1;
      intentos.set('rl:' + ipRL, regRL);
      if (regRL.fallos > 180) return sendJson(res, { ok:false, mensaje:'Demasiadas peticiones, espera un rato' });
      if (data.integridad !== INTEGRIDAD_VEXEL && data.integridad !== INTEGRIDAD_VEXEL_ANTERIOR) {
        return sendJson(res, { ok:false, mensaje:'Version vieja o app modificada, actualiza VEXEL' });
      }
      if (req.url === '/vexel/verificar-key') {
        const ip = ipDe(req);
        const reg = intentos.get(ip);
        if (reg && reg.hasta > Date.now()) return sendJson(res, { ok:false, mensaje:'Demasiados intentos, espera unos minutos' });
        const found = buscarKey(data.key);
        return setTimeout(() => {
          if (found) { intentos.delete(ip);
            return sendJson(res, { ok:true, token:crearToken(found.hash), mensaje:'Key valida, bienvenido a VEXEL' }); }
          const r = intentos.get(ip) || { fallos:0, hasta:0 };
          r.fallos += 1;
          if (r.fallos >= 8) { r.hasta = Date.now() + 10*60*1000; r.fallos = 0; }
          intentos.set(ip, r);
          return sendJson(res, { ok:false, mensaje:'Key invalida o desactivada' });
        }, 700);
      }
      const autorizado = data.token && verificarToken(data.token);
      if (!autorizado) return sendJson(res, { ok:false, mensaje:'Key o token invalido' });
      if (req.url === '/vexel/catalogo') {
        return sendJson(res, { ...vexelPublico(), bots: VEXEL_BOTS.filter(b => b.estado !== 'pendiente') });
      }
      if (req.url === '/vexel/subir-bot') {
        const red = ['whatsapp','telegram','discord'].includes(data.red) ? data.red : null;
        const nombre = String(data.nombre || '').trim().slice(0, 40);
        if (!red || !nombre) return sendJson(res, { ok:false, mensaje:'Falta la red o el nombre del bot' });
        const bot = { id:'bot-' + Date.now(), red, nombre,
          usuario: String(data.usuario || '').trim().slice(0, 40),
          descripcion: String(data.descripcion || '').trim().slice(0, 160),
          tipo: data.tipo === 'paga' ? 'paga' : 'free',
          emoji: String(data.emoji || '🤖').slice(0, 4),
          link: /^https:\/\//i.test(String(data.link || '').trim()) ? String(data.link).trim().slice(0, 200) : '', estado:'pendiente' };
        VEXEL_BOTS.push(bot);
        return sendJson(res, { ok:true, mensaje:'Bot enviado a revision de los admins', bot, conteo: vexelPublico().conteo });
      }
      if (req.url === '/vexel/vincular') {
        const bot = VEXEL_BOTS.find(b => b.id === data.botId);
        const codigo = String(data.codigo || '').trim().slice(0, 60);
        const nombre = String(data.nombre || '').trim().slice(0, 40);
        if (!bot || !codigo || !nombre) return sendJson(res, { ok:false, mensaje:'Falta tu nombre, el bot o tu codigo' });
        VEXEL_VINCULOS.push({ id:'vin-' + Date.now(), nombre, botId: bot.id, botNombre: bot.nombre, red: bot.red, codigo, estado:'pendiente', fecha: Date.now() });
        return sendJson(res, { ok:true, mensaje:'Listo ' + nombre + '. Tu vinculacion con ' + bot.nombre + ' quedo registrada, los admins ya la pueden ver.' });
      }
      if (req.url === '/vexel/chat/enviar') {
        const nombre = String(data.nombre || '').trim().slice(0, 30);
        const mensaje = String(data.mensaje || '').trim().slice(0, 300);
        if (!nombre || !mensaje) return sendJson(res, { ok:false, mensaje:'Falta tu nombre o el mensaje' });
        const msg = { id:'msg-' + Date.now() + '-' + Math.floor(Math.random()*9999), nombre, mensaje, fecha: Date.now() };
        VEXEL_CHAT.push(msg);
        if (VEXEL_CHAT.length > 300) VEXEL_CHAT = VEXEL_CHAT.slice(-300);
        return sendJson(res, { ok:true, mensaje:'Enviado', chat: VEXEL_CHAT.slice(-60) });
      }
      if (req.url === '/vexel/chat/listar') {
        return sendJson(res, { ok:true, chat: VEXEL_CHAT.slice(-60) });
      }
      if (req.url === '/vexel/soporte') {
        const nombre = String(data.nombre || '').trim().slice(0, 40);
        const mensaje = String(data.mensaje || '').trim().slice(0, 500);
        if (!nombre || !mensaje) return sendJson(res, { ok:false, mensaje:'Falta tu nombre o el mensaje' });
        const ticket = { id:'sop-' + Date.now(), nombre,
          tipo: ['error','queja','duda'].includes(data.tipo) ? data.tipo : 'duda',
          mensaje, contacto: String(data.contacto || '').trim().slice(0, 60),
          estado:'abierto', respuesta:'', fecha: Date.now() };
        VEXEL_SOPORTE.push(ticket);
        return sendJson(res, { ok:true, mensaje:'Recibido ' + nombre + ', tu mensaje ya llego a los admins.' });
      }
      return sendJson(res, { ok:false, mensaje:'Ruta no existe' });
    });
  }
  if (req.method === 'GET' && req.url.startsWith('/file/')) {
    const name = path.basename(decodeURIComponent(req.url.slice(6)));
    const file = path.join(FILES, name);
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end('no'); }
    res.writeHead(200, {
      'Content-Type': name.endsWith('.mp3') ? 'audio/mpeg' : 'video/mp4',
      'Content-Length': fs.statSync(file).size,
      'Content-Disposition': 'attachment; filename="' + name + '"',
    });
    return fs.createReadStream(file).pipe(res);
  }
  if (req.method === 'POST' && req.url === '/download') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      let data = {};
      try { data = JSON.parse(body); } catch {}
      const url = String(data.url || '');
      if (!/^https?:\/\//.test(url)) return sendJson(res, { ok: false, error: 'link invalido' });
      const audio = !!data.audio;
      const id = Date.now().toString(36);
      const out = path.join(FILES, id + '.%(ext)s');
      // Clientes que si usan PO token (mweb/tv/web_safari); web,android,ios
      // morian antes de pedir token. Deno viene con yt-dlp[deno] y es el
      // runtime JS por defecto; node queda de respaldo.
      const extra = ['--extractor-args','youtube:player_client=mweb,tv,web_safari',
        '--extractor-args','youtubepot-bgutilhttp:base_url=http://127.0.0.1:4416',
        '--js-runtimes','deno','--js-runtimes','node','--no-warnings'];
      const args = audio
        ? [...extra,'-x', '--audio-format', 'mp3', '--no-playlist', '-o', out, url]
        : [...extra,'-f', 'bv*[height<=720]+ba/b[height<=720]/b', '--merge-output-format', 'mp4',
           '--no-playlist', '-o', out, url];
      console.log('Descargando', audio ? 'audio' : 'video', url);
      execFile(YTDLP, args, { timeout: 10 * 60 * 1000 }, (err) => {
        const found = fs.readdirSync(FILES).find(f => f.startsWith(id + '.'));
        if (err || !found) {
          console.log('Fallo:', err && err.message);
          return sendJson(res, { ok: false, error: 'no se pudo descargar de ese link' });
        }
        const host = req.headers['x-forwarded-host'] || req.headers.host;
        sendJson(res, { ok: true, url: 'https://' + host + '/file/' + encodeURIComponent(found), filename: found });
        setTimeout(() => { try { fs.unlinkSync(path.join(FILES, found)); } catch {} }, 30 * 60 * 1000);
      });
    });
    return;
  }
  res.writeHead(404); res.end('H-MRT-HUB');
});
server.listen(7860, () => console.log('Servidor H-MRT en puerto 7860'));
