const $ = (id) => document.getElementById(id);
const guardado = {
  leer() { try { return localStorage.getItem('qr') ?? ''; } catch { return ''; } },
  poner(v) { try { localStorage.setItem('qr', v); } catch { /* bloqueado */ } },
};

// El QR abre /#v=CODIGO. Va después del # para que no quede en los registros del servidor,
// y se quita de la dirección para que nadie regale su voto al compartir el enlace.
let codigo = guardado.leer();
function leerQR() {
  const c = location.hash.match(/^#v=([A-Z2-9]{12})$/)?.[1];
  if (!c) return false;
  codigo = c;
  guardado.poner(c);
  history.replaceState(null, '', location.pathname);
  return true;
}

async function pedir(ruta, cuerpo) {
  const r = await fetch('/api' + ruta, cuerpo && {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo),
  }).catch(() => { throw new Error('No hay conexión.'); });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(json.error ?? 'No se pudo conectar.'), { codigo: json.codigo });
  return json;
}

let galeria = { participantes: [] };
let qr = 'invalido'; // valido | usado | invalido
let elegida = null;

function pintar() {
  const { participantes, abierta, resultados } = galeria;
  const total = participantes.length;
  const maximo = resultados ? Math.max(0, ...participantes.map((p) => p.votos)) : 0;

  $('titulo').textContent = resultados ? 'Resultados' : 'La galería';
  $('bajada').textContent = resultados ? 'Estos son los resultados de la votación.'
    : abierta ? 'Mira las fotos y elige tu favorita. Tienes un solo voto y es anónimo.'
    : 'Mira las fotos y ve pensando en tu favorita.';
  $('estado').textContent = !total ? ''
    : resultados ? 'Ordenados de más a menos votos.'
    : qr === 'usado' ? 'Tu voto ya está registrado. ¡Gracias!'
    : !abierta ? 'La votación está cerrada por ahora.'
    : qr === 'invalido' ? 'Para votar, escanea el QR de tu tarjeta.'
    : 'Toca una foto para verla en grande y votar.';

  const filtro = $('buscar').value.trim().toLocaleLowerCase('es');
  const visibles = participantes.filter((p) => p.nombre.toLocaleLowerCase('es').includes(filtro));
  $('buscar').hidden = total < 9;
  $('vacio').hidden = visibles.length > 0;
  const t = document.createElement('h3');
  t.textContent = total ? 'Nadie con ese nombre' : 'Las fotos están por llegar';
  $('vacio').replaceChildren(t, total ? 'Prueba con otro nombre.' : 'Vuelve en un rato para votar por tu favorita.');

  $('fotos').replaceChildren(...visibles.map((p) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    const marco = document.createElement('span');
    const dentro = document.createElement('span');
    const img = new Image();
    const nombre = document.createElement('strong');
    b.className = 'foto';
    marco.className = 'marco';
    img.loading = 'lazy';
    img.alt = '';
    img.src = `/api/fotos/${p.id}?m=1`;
    nombre.textContent = p.nombre;
    dentro.append(img);
    marco.append(dentro);
    b.append(marco, nombre);
    if (resultados) {
      const s = document.createElement('small');
      const votos = p.votos === 1 ? '1 voto' : `${p.votos} votos`;
      s.textContent = maximo && p.votos === maximo ? `Más votada, ${votos}` : votos;
      b.append(s);
    }
    b.onclick = () => abrir(p);
    li.append(b);
    return li;
  }));
}

function abrir(p) {
  elegida = p;
  const puede = galeria.abierta && qr === 'valido';
  $('d-foto').src = `/api/fotos/${p.id}`;
  $('d-foto').alt = `Foto de ${p.nombre}`;
  $('d-nombre').textContent = p.nombre;
  $('d-nota').textContent = qr === 'usado' ? 'Ya usaste tu voto.'
    : !galeria.abierta ? 'La votación está cerrada.'
    : qr === 'invalido' ? 'Para votar, escanea el QR de tu tarjeta.'
    : 'Tu voto es anónimo y no se puede cambiar.';
  $('d-votar').hidden = !puede;
  $('d-votar').textContent = `Votar por ${p.nombre}`;
  $('d-error').textContent = '';
  if (!$('detalle').open) $('detalle').showModal();
}

$('d-form').onsubmit = async (e) => {
  e.preventDefault();
  const p = elegida;
  $('d-votar').disabled = true;
  $('d-error').textContent = '';
  try {
    await pedir('/votar', { participante: p.id, codigo });
    qr = 'usado';
    pintar();
    $('detalle').close();
    $('g-titulo').textContent = `Votaste por ${p.nombre}`;
    $('gracias').showModal();
  } catch (err) {
    if (err.codigo === 'cerrada') galeria.abierta = false;
    if (['usado', 'invalido'].includes(err.codigo)) qr = err.codigo;
    if (['cerrada', 'usado', 'invalido'].includes(err.codigo)) {
      pintar();
      abrir(p);
    } else $('d-error').textContent = err.message;
  } finally {
    $('d-votar').disabled = false;
  }
};

for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('click', (e) => {
    if (e.target === d || e.target.closest('[data-cerrar]')) d.close();
  });
}
$('buscar').oninput = pintar;

async function cargar() {
  try {
    const [g, e] = await Promise.all([pedir('/galeria'), codigo ? pedir('/estado', { codigo }) : null]);
    galeria = g;
    qr = e?.qr ?? 'invalido';
    pintar();
  } catch (e) {
    $('estado').textContent = `${e.message} Recarga la página para intentar de nuevo.`;
  }
}
leerQR();
cargar();
addEventListener('hashchange', () => { if (leerQR()) cargar(); });
// Al volver a la pestaña se refresca: la votación pudo abrir o cerrar
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !document.querySelector('dialog[open]')) cargar();
});
