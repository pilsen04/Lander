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
// Por categoría: m = varones, f = damas
const CATEGORIAS = { '#varones': 'm', '#damas': 'f' };
const NOMBRE = { m: 'Ellos', f: 'Ellas' };
let tarjeta = { valido: false, voto: { m: false, f: false } };
let sexo = null; // categoría en pantalla; null = inicio
let elegida = null;
const otra = (s) => (s === 'm' ? 'f' : 'm');
const contar = (n) => (n === 1 ? '1 voto' : `${n} votos`);
const SIN_QR = 'Para votar, escanea el QR de tu tarjeta.';

function pintarInicio() {
  const { participantes, abierta, resultados } = galeria;
  const { valido, voto } = tarjeta;
  $('bajada').textContent = resultados ? 'Ya tenemos a los ganadores de la noche.'
    : abierta ? 'Vota por uno de ellos y por una de ellas. Tu voto es anónimo.'
    : 'Mira las fotos y ve pensando en tus favoritos.';
  $('aviso').textContent = resultados ? 'La votación terminó. Toca una categoría para ver quién ganó.'
    : valido && voto.m && voto.f ? 'Ya votaste en las dos categorías. ¡Gracias!'
    : !abierta ? 'La votación está cerrada por ahora.'
    : !valido ? SIN_QR : 'Tienes un voto para cada categoría.';
  for (const s of ['m', 'f']) {
    const n = participantes.filter((p) => p.sexo === s).length;
    $(`c-${s}`).textContent = resultados && n ? (s === 'm' ? 'Ver al ganador' : 'Ver a la ganadora')
      : voto[s] && !resultados ? 'Ya votaste'
      : n === 0 ? 'Aún sin fotos' : n === 1 ? '1 foto' : `${n} fotos`;
  }
}

// Foto con marco, nombre y, si ya hay resultados, sus votos
function fichaFoto(p, clase, src) {
  const b = document.createElement('button');
  const marco = document.createElement('span');
  const dentro = document.createElement('span');
  const img = new Image();
  const nombre = document.createElement('strong');
  b.className = clase;
  marco.className = 'marco';
  img.loading = 'lazy';
  img.alt = '';
  img.src = src;
  nombre.textContent = p.nombre;
  dentro.append(img);
  marco.append(dentro);
  b.append(marco, nombre);
  if (galeria.resultados) {
    const s = document.createElement('small');
    s.textContent = contar(p.votos);
    b.append(s);
  }
  b.onclick = () => abrir(p);
  return b;
}

function pintar() {
  $('portada').hidden = $('categorias').hidden = !!sexo;
  $('galeria').hidden = !sexo;
  pintarInicio();
  if (!sexo) return;

  const { abierta, resultados } = galeria;
  const personas = galeria.participantes.filter((p) => p.sexo === sexo);
  const total = personas.length;
  const maximo = resultados ? Math.max(0, ...personas.map((p) => p.votos)) : 0;
  const ganadores = maximo ? personas.filter((p) => p.votos === maximo) : [];
  for (const s of ['m', 'f']) $(`p-${s}`).setAttribute('aria-current', s === sexo ? 'page' : 'false');

  $('titulo').textContent = NOMBRE[sexo];
  $('estado').textContent = !total ? ''
    : resultados ? (!maximo ? 'Nadie recibió votos en esta categoría.'
      : ganadores.length > 1 ? `Empate entre ${ganadores.length}, con ${contar(maximo)} cada uno.` : 'La votación terminó.')
    : tarjeta.voto[sexo] ? 'Tu voto en esta categoría ya está registrado. ¡Gracias!'
    : !abierta ? 'La votación está cerrada por ahora.'
    : !tarjeta.valido ? SIN_QR : 'Toca una foto para verla en grande y votar.';

  const filtro = $('buscar').value.trim().toLocaleLowerCase('es');
  $('ganadores').hidden = !ganadores.length;
  $('ganadores').replaceChildren(...ganadores.map((p) => {
    const b = fichaFoto(p, 'ganador', `/api/fotos/${p.id}`);
    const t = document.createElement('em');
    t.textContent = sexo === 'm' ? 'Ganador' : 'Ganadora';
    b.prepend(t);
    return b;
  }));
  const visibles = personas.filter((p) => !ganadores.includes(p)).filter((p) => p.nombre.toLocaleLowerCase('es').includes(filtro));
  $('buscar').hidden = total < 9;
  $('demas').hidden = !ganadores.length || !visibles.length;
  $('vacio').hidden = visibles.length > 0 || (ganadores.length > 0 && !filtro);
  const t = document.createElement('h3');
  t.textContent = total ? 'Nadie con ese nombre' : 'Las fotos están por llegar';
  $('vacio').replaceChildren(t, total ? 'Prueba con otro nombre.' : 'Vuelve en un rato para votar.');

  $('fotos').replaceChildren(...visibles.map((p) => {
    const li = document.createElement('li');
    li.append(fichaFoto(p, 'foto', `/api/fotos/${p.id}?m=1`));
    return li;
  }));
}

function abrir(p) {
  elegida = p;
  const puede = galeria.abierta && tarjeta.valido && !tarjeta.voto[p.sexo];
  $('d-foto').src = `/api/fotos/${p.id}`;
  $('d-foto').alt = `Foto de ${p.nombre}`;
  $('d-nombre').textContent = p.nombre;
  $('d-nota').textContent = galeria.resultados ? contar(p.votos)
    : tarjeta.voto[p.sexo] ? `Ya usaste tu voto para ${NOMBRE[p.sexo].toLowerCase()}.`
    : !galeria.abierta ? 'La votación está cerrada.'
    : !tarjeta.valido ? SIN_QR : 'Tu voto es anónimo y no se puede cambiar.';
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
    tarjeta.voto[p.sexo] = true;
    pintar();
    $('detalle').close();
    $('g-titulo').textContent = `Votaste por ${p.nombre}`;
    const falta = otra(p.sexo);
    $('g-otra').hidden = tarjeta.voto[falta] || !galeria.participantes.some((x) => x.sexo === falta);
    $('g-otra').textContent = `Ahora vota por ${NOMBRE[falta].toLowerCase()}`;
    $('g-otra').onclick = () => {
      $('gracias').close();
      location.hash = falta === 'm' ? '#varones' : '#damas';
    };
    $('gracias').showModal();
  } catch (err) {
    if (err.codigo === 'cerrada') galeria.abierta = false;
    if (err.codigo === 'usado') tarjeta.voto[p.sexo] = true;
    if (err.codigo === 'invalido') tarjeta.valido = false;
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
    tarjeta = e ?? { valido: false, voto: { m: false, f: false } };
    pintar();
  } catch (e) {
    $(sexo ? 'estado' : 'aviso').textContent = `${e.message} Recarga la página para intentar de nuevo.`;
  }
}
function navegar() {
  const nueva = CATEGORIAS[location.hash] ?? null;
  if (nueva === sexo) return;
  sexo = nueva;
  $('buscar').value = '';
  pintar();
  if (sexo) scrollTo({ top: 0, behavior: 'instant' });
  else $('categorias').scrollIntoView({ behavior: 'instant' });
}

leerQR();
sexo = CATEGORIAS[location.hash] ?? null;
$('portada').hidden = $('categorias').hidden = !!sexo;
$('galeria').hidden = !sexo;
cargar();
addEventListener('hashchange', () => {
  if (leerQR()) { sexo = null; cargar(); } else navegar();
});
// Al volver a la pestaña se refresca: la votación pudo abrir o cerrar
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !document.querySelector('dialog[open]')) cargar();
});
// Quien tiene la página abierta ve solo cuándo abre, cuándo cierra y quién ganó
setInterval(async () => {
  if (document.hidden || document.querySelector('dialog[open]')) return;
  const nueva = await pedir('/galeria').catch(() => null);
  if (!nueva || document.querySelector('dialog[open]') || JSON.stringify(nueva) === JSON.stringify(galeria)) return;
  galeria = nueva;
  pintar();
}, 15000);
