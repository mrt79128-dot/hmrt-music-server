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
  res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(b);
}

// TeleBots: catalogo + anuncio desde el servidor (editar aqui y desplegar)
const TELEBOTS = {
  "ok": true,
  "app": "TeleBots",
  "version": "2.7",
  "anuncio": "Próximamente los bots de la empresa ✈",
  "mantenimiento": false,
  "mensajeMantenimiento": "TeleBots está en mantenimiento, vuelve en un rato.",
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
  return KEYS.find(x => x.activa && x.hash.length === h.length &&
    crypto.timingSafeEqual(Buffer.from(x.hash), h));
}
function crearToken(keyHash) {
  const payload = Buffer.from(JSON.stringify({
    k: keyHash.slice(0, 16),
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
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
