// Servidor de descargas H-MRT-HUB: la app manda el link, aqui se
// descarga con yt-dlp y se devuelve el archivo. Sin anuncios.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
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
  "version": "2.5",
  "anuncio": "Próximamente los bots de la empresa ✈",
  "mantenimiento": false,
  "mensajeMantenimiento": "TeleBots está en mantenimiento, vuelve en un rato.",
  "bots": [],
  "canales": []
};

// Keys de TeleBots (despues se generan desde el panel)
const KEYS = [
  { key: 'Vexel v1', activa: true, nota: 'key inicial' },
];

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/ping') return sendJson(res, { ok: true, app: 'H-MRT MUSIC server' });
  if (req.method === 'POST' && req.url === '/verificar-key') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      let data = {};
      try { data = JSON.parse(body); } catch {}
      const k = String(data.key || '').trim().toLowerCase();
      const found = KEYS.find(x => x.activa && x.key.trim().toLowerCase() === k);
      return sendJson(res, found
        ? { ok: true, mensaje: 'Key valida, bienvenido a TeleBots' }
        : { ok: false, mensaje: 'Key invalida o desactivada' });
    });
    return;
  }
  if (req.method === 'GET' && (req.url === '/telebots' || req.url.startsWith('/telebots?'))) return sendJson(res, TELEBOTS);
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
