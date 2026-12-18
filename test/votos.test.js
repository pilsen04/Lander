import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.ADMIN_PASSWORD = 'clave-de-prueba';
process.env.DATOS = 'memory://';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? ''; // vacío = PGlite en memoria

let servidor, base, admin, ana, eva, beto;
let codigos;
const foto = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200)]).toString('base64');

async function pedir(metodo, ruta, cuerpo, cookie = '') {
  const r = await fetch(base + ruta, {
    method: metodo,
    headers: { 'content-type': 'application/json', cookie },
    body: cuerpo && JSON.stringify(cuerpo),
  });
  return { estado: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], json: await r.json() };
}

before(async () => {
  const { default: app } = await import('../api/index.js');
  servidor = app.listen(0);
  base = `http://localhost:${servidor.address().port}/api`;
  admin = (await pedir('POST', '/login', { clave: 'clave-de-prueba' })).cookie;
  const alta = (nombre, sexo) => pedir('POST', '/admin/participantes', { nombre, sexo, foto, miniatura: foto }, admin);
  ana = (await alta('Ana', 'f')).json.id;
  eva = (await alta('Eva', 'f')).json.id;
  beto = (await alta('Beto', 'm')).json.id;
  assert.equal((await alta('Sin sexo')).estado, 400);
  const { lote } = (await pedir('POST', '/admin/codigos', { cantidad: 12 }, admin)).json;
  codigos = (await pedir('GET', `/admin/codigos?lote=${lote}`, null, admin)).json.codigos;
});
after(() => { servidor.close(); setTimeout(() => process.exit(), 200).unref(); });

const ajustar = (a) => pedir('PATCH', '/admin/ajustes', a, admin);
const votar = (participante, codigo) => pedir('POST', '/votar', { participante, codigo });
const panel = async () => (await pedir('GET', '/admin/panel', null, admin)).json;
const votosDe = async (id) => (await panel()).participantes.find((p) => p.id === id).votos;

test('el panel exige sesión', async () => {
  assert.equal((await pedir('GET', '/sesion')).json.admin, false);
  assert.equal((await pedir('GET', '/sesion', null, admin)).json.admin, true);
  assert.equal((await pedir('GET', '/admin/panel')).estado, 401);
  assert.equal((await pedir('GET', '/admin/panel', null, 'admin=9999999999999.falsa')).estado, 401);
  assert.equal((await pedir('POST', '/login', { clave: 'otra' })).estado, 401);
});

test('los códigos son únicos y solo los ve el admin', async () => {
  assert.equal(new Set(codigos).size, 12);
  assert.equal((await pedir('GET', '/admin/codigos?lote=1')).estado, 401);
  const otro = (await pedir('POST', '/admin/codigos', { cantidad: 1 }, admin)).json;
  assert.equal(otro.lote, 2);
  const suelto = (await pedir('GET', '/admin/codigos?lote=2', null, admin)).json.codigos[0];
  assert.equal((await pedir('DELETE', '/admin/codigos/lote/2')).estado, 401);
  assert.equal((await pedir('DELETE', '/admin/codigos/lote/2', null, admin)).estado, 200);
  assert.equal((await pedir('POST', '/estado', { codigo: suelto })).json.valido, false);
  assert.equal((await panel()).lotes.length, 1);
});

test('cerrada no acepta votos', async () => {
  assert.equal((await votar(ana, codigos[0])).json.codigo, 'cerrada');
  await ajustar({ abierta: true });
});

test('un voto por categoría y por QR, también en simultáneo', async () => {
  const r = await Promise.all(Array.from({ length: 8 }, () => votar(ana, codigos[0])));
  assert.equal(r.filter((x) => x.estado === 200).length, 1);
  assert.equal((await votar(eva, codigos[0])).json.codigo, 'usado'); // otra dama: no
  assert.deepEqual((await pedir('POST', '/estado', { codigo: codigos[0] })).json, { valido: true, voto: { m: false, f: true } });
  assert.equal((await votar(beto, codigos[0])).estado, 200); // un varón: sí
  assert.equal((await votar(beto, codigos[0])).json.codigo, 'usado');
  assert.equal((await pedir('PATCH', `/admin/participantes/${beto}`, { sexo: 'f' }, admin)).estado, 409);
  assert.equal((await votar(beto, 'INVENTADO123')).json.codigo, 'invalido');
  assert.equal((await votar(beto)).json.codigo, 'invalido');
});

test('si la foto no existe, el QR no se gasta', async () => {
  assert.equal((await votar('00000000-0000-4000-8000-000000000000', codigos[1])).estado, 404);
  assert.deepEqual((await pedir('POST', '/estado', { codigo: codigos[1] })).json, { valido: true, voto: { m: false, f: false } });
});

test('no se pierden votos simultáneos de personas distintas', async () => {
  await Promise.all(codigos.slice(1).map((c) => votar(beto, c)));
  const p = await panel();
  assert.equal(p.usados, 12);
  // abierta: nadie ve conteos
  assert.equal(p.participantes[0].votos, undefined);
  assert.equal((await pedir('GET', '/galeria')).json.participantes[0].votos, undefined);
  assert.equal((await pedir('POST', '/admin/reiniciar', {}, admin)).estado, 409);
  // cerrar no revela nada, ni aunque la base traiga las dos opciones activas de antes
  const { q } = await import('../api/_db.js');
  await q('UPDATE ajustes SET resultados = true');
  assert.deepEqual((await ajustar({ abierta: false })).json, { abierta: false, resultados: false, subida: true });
  await ajustar({ abierta: true });
  // mostrar resultados cierra la votación por sí solo
  assert.deepEqual((await ajustar({ resultados: true })).json, { abierta: false, resultados: true, subida: true });
  assert.equal(await votosDe(ana), 1);
  assert.equal(await votosDe(beto), 12);
  assert.equal((await pedir('GET', '/galeria')).json.participantes[0].votos, 12);
});

test('el admin ve el detalle anónimo, solo con la votación cerrada', async () => {
  const { detalle } = await panel();
  assert.equal(detalle.length, 12);
  assert.equal(detalle.filter((v) => v.ella === 'Ana' && v.el === 'Beto').length, 1); // un mismo votante, los dos votos
  assert.equal(detalle.filter((v) => v.ella === null && v.el === 'Beto').length, 11);
  assert.deepEqual(Object.keys(detalle[0]).sort(), ['el', 'ella']);
  const { q } = await import('../api/_db.js');
  for (const { votante } of await q('SELECT votante FROM papeletas')) assert.ok(!codigos.includes(votante));
  await ajustar({ abierta: true });
  assert.equal((await panel()).detalle, null);
  assert.equal((await pedir('GET', '/galeria')).json.resultados, false); // reabrir oculta los resultados
  await ajustar({ abierta: false });
});

test('la base no guarda nada que una el QR con lo votado', async () => {
  const { q } = await import('../api/_db.js');
  const columnas = await q(`SELECT table_name || '.' || column_name AS c FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name <> 'participantes' ORDER BY 1`);
  assert.deepEqual(columnas.map((x) => x.c), [
    'ajustes.abierta', 'ajustes.id', 'ajustes.resultados', 'ajustes.secreto', 'ajustes.subida',
    'codigos.codigo', 'codigos.lote', 'codigos.usado_f', 'codigos.usado_m', 'intentos.creado', 'intentos.ip',
    'papeletas.f', 'papeletas.m', 'papeletas.votante',
    'recuerdos.creado', 'recuerdos.foto', 'recuerdos.id', 'recuerdos.miniatura',
  ]);
});

test('reiniciar deja todo en cero y los QR sirven de nuevo', async () => {
  assert.equal((await pedir('POST', '/admin/reiniciar', {}, admin)).estado, 200);
  const p = await panel();
  assert.equal(p.usados, 0);
  assert.equal(p.detalle.length, 0);
  assert.equal(await votosDe(beto), 0);
});

test('galería libre: cualquiera sube y descarga, solo el admin borra o cierra', async () => {
  const subir = (f = foto) => pedir('POST', '/recuerdos', { foto: f, miniatura: foto });
  const { id } = (await subir()).json;
  assert.equal((await subir('PHN2Zz4=')).estado, 400);
  assert.deepEqual((await pedir('GET', '/recuerdos')).json, { subida: true, fotos: [id] });
  const r = await fetch(`${base}/recuerdos/${id}?d=1`);
  assert.equal(r.headers.get('content-type'), 'image/jpeg');
  assert.match(r.headers.get('content-disposition'), /attachment; filename="?fiesta-lander-/);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), Buffer.from(foto, 'base64'));
  assert.equal((await pedir('DELETE', `/admin/recuerdos/${id}`)).estado, 401);
  await pedir('DELETE', `/admin/recuerdos/${id}`, null, admin);
  assert.equal((await pedir('GET', '/recuerdos')).json.fotos.length, 0);
  await ajustar({ subida: false });
  assert.equal((await subir()).estado, 403);
});

test('rechaza imágenes que no son JPEG', async () => {
  const r = await pedir('POST', '/admin/participantes', { nombre: 'X', sexo: 'm', foto: 'PHN2Zz4=', miniatura: foto }, admin);
  assert.equal(r.estado, 400);
});
