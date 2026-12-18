import crypto from 'node:crypto';
import express from 'express';
import { q, transaccion } from './_db.js';

const PROD = !!process.env.VERCEL;
// Clave del panel cifrada (sal:scrypt). ADMIN_PASSWORD, si existe, la reemplaza.
const CLAVE = 'ed8bfd8ccb5c0b2fb15bc69e5bde95d6:0f016553fcf925c06675b4ecee94df72dc8c5a894ff12fad05bcf23daa3dc1c3';
let secreto;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const app = express();
export default app;
app.disable('x-powered-by');

// ---------- utilidades ----------
const hmac = (t) => crypto.createHmac('sha256', secreto).update(t).digest('base64url');
const iguales = (a, b) => crypto.timingSafeEqual(Buffer.from(hmac(a)), Buffer.from(hmac(b)));
function claveCorrecta(clave) {
  if (process.env.ADMIN_PASSWORD) return iguales(clave, process.env.ADMIN_PASSWORD);
  const [sal, hash] = CLAVE.split(':');
  return crypto.timingSafeEqual(crypto.scryptSync(clave, sal, 32), Buffer.from(hash, 'hex'));
}
const ipDe = (req) => (PROD && req.headers['x-real-ip']) || req.socket.remoteAddress || '';
const cookie = (req, n) =>
  (req.headers.cookie ?? '').split('; ').find((c) => c.startsWith(n + '='))?.slice(n.length + 1);
const ponerCookie = (res, n, v, dias, sameSite) =>
  res.cookie(n, v, { httpOnly: true, secure: PROD, sameSite, maxAge: dias * 864e5, path: '/' });
const texto = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
// Las listas las guarda unos segundos el CDN (aguanta a toda la fiesta), nunca el navegador
const cacheCorta = (res) => res.set({
  'Cache-Control': 'no-cache', 'CDN-Cache-Control': 'max-age=5, stale-while-revalidate=10',
});
const error = (res, estado, mensaje, codigo) => res.status(estado).json({ error: mensaje, codigo });

app.use(async (req, res, next) => {
  secreto ??= (await q('SELECT secreto FROM ajustes'))[0].secreto;
  res.set('Cache-Control', 'no-store');
  next();
});
app.use('/api/admin/participantes', express.json({ limit: '4mb' })); // las fotos llegan ya reducidas
app.use('/api/recuerdos', express.json({ limit: '3mb' }));
app.use(express.json({ limit: '20kb' }));

// ---------- público ----------
// Con la votación abierta nadie ve conteos, ni el admin: mirando quién acaba de
// votar y qué número subió se sabría el voto.
async function lista(conVotos) {
  return q(`SELECT id, nombre, sexo${conVotos ? ', votos' : ''} FROM participantes
            ORDER BY ${conVotos ? 'votos DESC, ' : ''}nombre, id`);
}

app.get('/api/galeria', async (req, res) => {
  const [a] = await q('SELECT abierta, resultados FROM ajustes');
  const resultados = a.resultados && !a.abierta;
  cacheCorta(res);
  const participantes = (await lista(resultados)).filter((p) => p.sexo);
  res.json({ abierta: a.abierta, resultados, participantes });
});

const servirFoto = (tabla) => async (req, res) => {
  const columna = req.query.m ? 'miniatura' : 'foto';
  const [f] = await q(`SELECT ${columna} AS datos FROM ${tabla} WHERE id = $1`, [req.params.id]);
  if (!f) return error(res, 404, 'No existe.');
  res.set('Cache-Control', 'public, max-age=86400, s-maxage=86400');
  res.set('X-Content-Type-Options', 'nosniff');
  if (req.query.d) res.attachment(`fiesta-lander-${req.params.id.slice(0, 8)}.jpg`);
  res.type('image/jpeg').send(Buffer.from(f.datos));
};
app.get('/api/fotos/:id', servirFoto('participantes'));

// ---------- galería libre ----------
// Comparte la base con la votación: este tope evita que las fotos la llenen y nadie pueda votar
const TOPE_RECUERDOS = 350 * 1024 * 1024; // el plan gratis de Neon da 512 MB

app.get('/api/recuerdos', async (req, res) => {
  const [a] = await q('SELECT subida FROM ajustes');
  const filas = await q('SELECT id FROM recuerdos ORDER BY creado DESC, id');
  cacheCorta(res);
  res.json({ subida: a.subida, fotos: filas.map((f) => f.id) });
});
app.get('/api/recuerdos/:id', servirFoto('recuerdos'));

app.post('/api/recuerdos', async (req, res) => {
  const foto = jpeg(req.body?.foto);
  const miniatura = jpeg(req.body?.miniatura);
  if (!foto || !miniatura || miniatura.length > 400_000) return error(res, 400, 'La imagen no es válida.');
  const [a] = await q("SELECT subida, pg_total_relation_size('recuerdos')::float8 AS peso FROM ajustes");
  if (!a.subida) return error(res, 403, 'La subida de fotos está cerrada.');
  if (a.peso > TOPE_RECUERDOS) return error(res, 507, 'La galería está llena.');
  const [r] = await q('INSERT INTO recuerdos (foto, miniatura) VALUES ($1, $2) RETURNING id', [foto, miniatura]);
  res.status(201).json(r);
});

// El código viene del QR personal. Nunca se guarda junto a lo votado: la papeleta lleva un cifrado.
app.post('/api/estado', async (req, res) => {
  const [c] = await q('SELECT usado_m AS m, usado_f AS f FROM codigos WHERE codigo = $1', [texto(req.body?.codigo, 20)]);
  res.json({ valido: !!c, voto: c ?? { m: false, f: false } });
});

app.post('/api/votar', async (req, res) => {
  const participante = texto(req.body?.participante, 40);
  const codigo = texto(req.body?.codigo, 20);
  if (!UUID.test(participante)) return error(res, 400, 'Elige una foto.');
  const no = (estado, mensaje, motivo) => Object.assign(new Error(mensaje), { rechazo: estado, motivo });
  try {
    await transaccion(async (tx) => {
      const [a] = await tx('SELECT abierta FROM ajustes');
      if (!a.abierta) throw no(403, 'La votación está cerrada.', 'cerrada');
      const [p] = await tx('SELECT sexo FROM participantes WHERE id = $1', [participante]);
      if (!p?.sexo) throw no(404, 'Esa foto ya no está en la galería. Elige otra.');
      const columna = p.sexo === 'm' ? 'usado_m' : 'usado_f';
      // El UPDATE bloquea el código: dos pedidos simultáneos no pueden gastar el mismo voto
      const [c] = await tx(
        `UPDATE codigos SET ${columna} = true WHERE codigo = $1 AND NOT ${columna} RETURNING codigo`, [codigo]);
      if (!c) {
        const [existe] = await tx('SELECT 1 FROM codigos WHERE codigo = $1', [codigo]);
        throw existe ? no(409, `Con esta tarjeta ya se votó por ${p.sexo === 'm' ? 'ellos' : 'ellas'}.`, 'usado')
          : no(403, 'Escanea el QR de tu tarjeta para votar.', 'invalido');
      }
      const [sumado] = await tx(
        'UPDATE participantes SET votos = votos + 1 WHERE id = $1 AND sexo = $2 RETURNING id', [participante, p.sexo]);
      if (!sumado) throw no(404, 'Esa foto ya no está en la galería. Elige otra.'); // se deshace todo
      const s = p.sexo === 'm' ? 'm' : 'f';
      await tx(`INSERT INTO papeletas (votante, ${s}) VALUES ($1, $2)
                ON CONFLICT (votante) DO UPDATE SET ${s} = EXCLUDED.${s}`, [hmac('papeleta' + codigo), participante]);
    });
  } catch (e) {
    if (e.rechazo) return error(res, e.rechazo, e.message, e.motivo);
    throw e;
  }
  res.json({ ok: true });
});

// ---------- admin ----------
app.post('/api/login', async (req, res) => {
  const ip = ipDe(req);
  await q("DELETE FROM intentos WHERE creado < now() - interval '15 minutes'");
  const [{ n }] = await q('SELECT count(*)::int AS n FROM intentos WHERE ip = $1', [ip]);
  if (n >= 10) return error(res, 429, 'Demasiados intentos. Espera 15 minutos.');
  if (!claveCorrecta(texto(req.body?.clave, 200))) {
    await q('INSERT INTO intentos (ip) VALUES ($1)', [ip]);
    return error(res, 401, 'Clave incorrecta.');
  }
  const vence = String(Date.now() + 864e5);
  ponerCookie(res, 'admin', `${vence}.${hmac('admin' + vence)}`, 1, 'strict');
  res.json({ ok: true });
});

app.post('/api/logout', (req, res) => {
  res.clearCookie('admin', { path: '/' });
  res.json({ ok: true });
});

function esAdmin(req) {
  const [vence, firma] = (cookie(req, 'admin') ?? '').split('.');
  return !!firma && Number(vence) > Date.now() && iguales(firma, hmac('admin' + vence));
}
app.get('/api/sesion', (req, res) => res.json({ admin: esAdmin(req) }));
app.use('/api/admin', (req, res, next) => (esAdmin(req) ? next() : error(res, 401, 'Inicia sesión.')));

app.get('/api/admin/panel', async (req, res) => {
  const [ajustes] = await q('SELECT abierta, resultados, subida FROM ajustes');
  const [participantes, lotes, [{ usados }], detalle] = await Promise.all([
    lista(!ajustes.abierta),
    q('SELECT lote, count(*)::int AS total FROM codigos GROUP BY lote ORDER BY lote DESC'),
    q('SELECT count(*)::int AS usados FROM codigos WHERE usado_m OR usado_f'),
    // Ordenado por el cifrado: el número de votante no dice quién votó antes
    ajustes.abierta ? null : q(`SELECT f.nombre AS ella, m.nombre AS el FROM papeletas p
      LEFT JOIN participantes f ON f.id = p.f LEFT JOIN participantes m ON m.id = p.m ORDER BY p.votante`),
  ]);
  res.json({ ajustes, participantes, lotes, usados, detalle });
});

app.patch('/api/admin/ajustes', async (req, res) => {
  const { abierta = null, resultados = null, subida = null } = req.body ?? {};
  if (![abierta, resultados, subida].every((v) => v === null || typeof v === 'boolean')) {
    return error(res, 400, 'Valor inválido.');
  }
  const [a] = await q(
    // Mostrar resultados cierra la votación, y volver a abrirla los oculta
    `UPDATE ajustes SET
       abierta = CASE WHEN $2::boolean THEN false ELSE COALESCE($1::boolean, abierta) END,
       resultados = CASE WHEN $2::boolean THEN true WHEN $1::boolean OR abierta THEN false
                    ELSE COALESCE($2::boolean, resultados) END,
       subida = COALESCE($3::boolean, subida)
     RETURNING abierta, resultados, subida`,
    [abierta, resultados, subida],
  );
  res.json(a);
});

const SEXOS = ['m', 'f'];
const jpeg = (b64) => {
  const b = Buffer.from(typeof b64 === 'string' ? b64 : '', 'base64');
  return b.length > 100 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? b : null;
};

app.post('/api/admin/participantes', async (req, res) => {
  const nombre = texto(req.body?.nombre, 80);
  const foto = jpeg(req.body?.foto);
  const miniatura = jpeg(req.body?.miniatura);
  if (!nombre) return error(res, 400, 'Falta el nombre.');
  if (!SEXOS.includes(req.body.sexo)) return error(res, 400, 'Elige si es varón o dama.');
  if (!foto || !miniatura) return error(res, 400, 'La imagen no es válida.');
  const [p] = await q(
    'INSERT INTO participantes (nombre, foto, miniatura, sexo) VALUES ($1, $2, $3, $4) RETURNING id',
    [nombre, foto, miniatura, req.body.sexo],
  );
  res.status(201).json(p);
});

app.param('id', (req, res, next, id) => (UUID.test(id) ? next() : error(res, 404, 'No existe.')));

app.patch('/api/admin/participantes/:id', async (req, res) => {
  const { id } = req.params;
  if (req.body?.sexo !== undefined) {
    if (!SEXOS.includes(req.body.sexo)) return error(res, 400, 'Elige si es varón o dama.');
    // Con la votación abierta movería votos de una categoría a la otra
    const [p] = await q(
      `UPDATE participantes SET sexo = $1 WHERE id = $2
       AND (sexo IS NULL OR NOT (SELECT abierta FROM ajustes)) RETURNING id`, [req.body.sexo, id]);
    if (!p) return error(res, 409, 'Cierra la votación para cambiar a alguien de categoría.');
    return res.json({ ok: true });
  }
  const nombre = texto(req.body?.nombre, 80);
  if (!nombre) return error(res, 400, 'Falta el nombre.');
  await q('UPDATE participantes SET nombre = $1 WHERE id = $2', [nombre, id]);
  res.json({ ok: true });
});

app.delete('/api/admin/participantes/:id', async (req, res) => {
  await q('DELETE FROM participantes WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

app.delete('/api/admin/recuerdos/:id', async (req, res) => {
  await q('DELETE FROM recuerdos WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

app.post('/api/admin/codigos', async (req, res) => {
  const cantidad = req.body?.cantidad;
  if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 1000) {
    return error(res, 400, 'Escribe una cantidad entre 1 y 1000.');
  }
  const letras = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const uno = () => Array.from({ length: 12 }, () => letras[crypto.randomInt(letras.length)]).join('');
  const [{ lote }] = await q(
    `WITH n AS (SELECT COALESCE(max(lote), 0) + 1 AS lote FROM codigos)
     INSERT INTO codigos (codigo, lote) SELECT c, n.lote FROM n, unnest($1::text[]) AS c RETURNING lote`,
    [Array.from({ length: cantidad }, uno)],
  );
  res.status(201).json({ lote });
});

app.delete('/api/admin/codigos/lote/:lote', async (req, res) => {
  if (!/^\d{1,9}$/.test(req.params.lote)) return error(res, 400, 'Lote inválido.');
  await q('DELETE FROM codigos WHERE lote = $1', [Number(req.params.lote)]);
  res.json({ ok: true });
});

app.get('/api/admin/codigos', async (req, res) => {
  const lote = Number(req.query.lote);
  if (!Number.isInteger(lote) || lote > 1e9) return error(res, 400, 'Lote inválido.');
  const filas = await q('SELECT codigo FROM codigos WHERE lote = $1 ORDER BY codigo', [lote]);
  res.json({ codigos: filas.map((f) => f.codigo) });
});

// Para borrar las pruebas antes del evento: votos a cero y los QR impresos vuelven a servir
app.post('/api/admin/reiniciar', async (req, res) => {
  const hecho = await transaccion(async (tx) => {
    const [a] = await tx('SELECT abierta FROM ajustes');
    if (a.abierta) return false;
    await tx('UPDATE participantes SET votos = 0');
    await tx('DELETE FROM papeletas');
    await tx('UPDATE codigos SET usado_m = false, usado_f = false');
    return true;
  });
  if (!hecho) return error(res, 409, 'Cierra la votación antes de reiniciarla.');
  res.json({ ok: true });
});

app.use('/api', (req, res) => error(res, 404, 'No existe.'));
app.use((e, req, res, next) => {
  if (e.type === 'entity.too.large') return error(res, 413, 'La imagen pesa demasiado.');
  if (e.status === 400) return error(res, 400, 'Pedido inválido.');
  console.error(e);
  error(res, 500, e.aviso ?? 'Algo falló en el servidor. Intenta de nuevo.');
});
