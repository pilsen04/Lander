import { preparar } from './imagen.js';

const $ = (id) => document.getElementById(id);
const POR_PAGINA = 60;
let esAdmin = false; // solo muestra los botones: el permiso lo revisa el servidor
let fotos = [];
let propias = []; // recién subidas: la lista del servidor puede tardar unos segundos en traerlas
const borradas = new Set(); // lo mismo al borrar
let limite = POR_PAGINA;
let actual = null;

async function pedir(metodo, ruta, cuerpo) {
  const r = await fetch('/api' + ruta, {
    method: metodo, headers: { 'content-type': 'application/json' }, body: cuerpo && JSON.stringify(cuerpo),
  }).catch(() => { throw new Error('No hay conexión.'); });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(json.error ?? 'No se pudo conectar.');
  return json;
}

let pintado = '';
function pintar() {
  const todas = [...new Set([...propias, ...fotos])].filter((id) => !borradas.has(id));
  const visibles = todas.slice(0, limite);
  $('vacio').hidden = todas.length > 0;
  $('mas').hidden = todas.length <= limite;
  if (visibles.join() === pintado) return; // no redibujar si no cambió nada
  pintado = visibles.join();
  $('fotos').replaceChildren(...visibles.map((id, i) => {
    const img = new Image();
    img.loading = 'lazy';
    img.alt = `Foto ${i + 1}`;
    img.src = `/api/recuerdos/${id}?m=1`;
    const b = document.createElement('button');
    b.append(img);
    b.onclick = () => {
      actual = id;
      $('d-foto').src = `/api/recuerdos/${id}`;
      $('d-bajar').href = `/api/recuerdos/${id}?d=1`;
      $('detalle').showModal();
    };
    const li = document.createElement('li');
    li.append(b);
    if (esAdmin) {
      const x = document.createElement('button');
      x.className = 'borrar';
      x.textContent = 'Borrar';
      x.setAttribute('aria-label', `Borrar la foto ${i + 1}`);
      x.onclick = () => borrar(id);
      li.append(x);
    }
    return li;
  }));
}

async function cargar() {
  try {
    const d = await pedir('GET', '/recuerdos');
    fotos = d.fotos;
    propias = propias.filter((id) => !fotos.includes(id));
    $('subir').hidden = !d.subida;
    pintar();
  } catch (e) {
    if (!pintado) $('error').textContent = `${e.message} Recarga la página para intentar de nuevo.`;
  }
}

async function subir(archivos) {
  $('error').textContent = '';
  $('subir').classList.add('ocupado');
  let listas = 0;
  let ilegibles = 0;
  try {
    for (const [i, a] of archivos.entries()) {
      $('estado').textContent = archivos.length === 1 ? 'Subiendo la foto…' : `Subiendo ${i + 1} de ${archivos.length}…`;
      const foto = await preparar(a).catch(() => null);
      if (!foto) { ilegibles++; continue; }
      const { id } = await pedir('POST', '/recuerdos', foto);
      propias.unshift(id);
      listas++;
      pintar();
    }
  } catch (e) {
    $('error').textContent = archivos.length > 1 ? `${e.message} Se subieron ${listas} de ${archivos.length}.` : e.message;
  }
  if (ilegibles) $('error').textContent = `${ilegibles === 1 ? 'Una foto no se pudo' : `${ilegibles} fotos no se pudieron`} leer. Usa JPG o PNG.`;
  $('estado').textContent = !listas ? '' : listas === 1 ? 'Listo, tu foto ya está en la galería.' : `Listo, ${listas} fotos ya están en la galería.`;
  $('subir').classList.remove('ocupado');
}
for (const id of ['camara', 'archivos']) {
  $(id).onchange = (e) => {
    const archivos = [...e.target.files];
    e.target.value = '';
    if (archivos.length) subir(archivos);
  };
}

$('mas').onclick = () => { limite += POR_PAGINA; pintar(); };
$('d-cerrar').onclick = () => $('detalle').close();
$('detalle').onclick = (e) => { if (e.target === $('detalle')) $('detalle').close(); };
async function borrar(id) {
  if (!confirm('¿Borrar esta foto de la galería? No se puede deshacer.')) return;
  try {
    await pedir('DELETE', `/admin/recuerdos/${id}`);
    borradas.add(id);
    pintar();
  } catch (e) { $('error').textContent = e.message; }
  $('detalle').close();
}
$('d-borrar').onclick = () => borrar(actual);

cargar();
pedir('GET', '/sesion').then((s) => {
  esAdmin = s.admin;
  $('d-borrar').hidden = !esAdmin;
  pintado = '';
  if (esAdmin) pintar();
}).catch(() => {});
setInterval(() => { if (!document.hidden && !$('detalle').open) cargar(); }, 20000);
