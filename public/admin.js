import { preparar } from './imagen.js';

const $ = (id) => document.getElementById(id);
const crear = (etiqueta, props = {}, ...hijos) => {
  const e = Object.assign(document.createElement(etiqueta), props);
  e.append(...hijos);
  return e;
};
// Selector Varón / Dama
let grupos = 0;
function selectorSexo(valor, alCambiar) {
  const name = `sexo-${++grupos}`;
  return crear('fieldset', { className: 'sexo', ariaLabel: 'Categoría' }, ...[['m', 'Varón'], ['f', 'Dama']].map(([v, t]) => {
    const i = crear('input', { type: 'radio', name, value: v, checked: v === valor, required: true });
    i.onchange = () => alCambiar(v);
    return crear('label', {}, i, crear('span', { textContent: t }));
  }));
}
const plural = (n) => (n === 1 ? '1 voto' : `${n} votos`);

async function pedir(metodo, ruta, cuerpo) {
  const r = await fetch('/api' + ruta, {
    method: metodo,
    headers: { 'content-type': 'application/json' },
    body: cuerpo && JSON.stringify(cuerpo),
  }).catch(() => { throw new Error('No hay conexión.'); });
  const json = await r.json().catch(() => ({}));
  if (r.status === 401 && ruta !== '/login') mostrar(false);
  if (!r.ok) throw new Error(json.error ?? 'No se pudo conectar.');
  return json;
}

function mostrar(dentro) {
  $('login').hidden = dentro;
  $('panel').hidden = !dentro;
}

// Ejecuta una acción, refresca el panel y muestra el error si falla
async function accion(fn) {
  $('error').textContent = '';
  let fallo;
  try { await fn(); } catch (e) { fallo = e.message; }
  await refrescar(true);
  if (fallo) {
    $('error').textContent = fallo;
    scrollTo({ top: 0 });
  }
}

async function refrescar(forzar) {
  let d;
  try {
    d = await pedir('GET', '/admin/panel');
  } catch (e) {
    if (!$('panel').hidden) $('error').textContent = e.message;
    else if (e.message !== 'Inicia sesión.') $('l-error').textContent = e.message;
    return;
  }
  // No repintar mientras alguien edita un nombre
  if (!forzar && $('participantes').contains(document.activeElement)) return;
  mostrar(true);
  const conVotos = !d.ajustes.abierta;
  const tarjetas = d.lotes.reduce((s, l) => s + l.total, 0);
  $('abierta').checked = d.ajustes.abierta;
  $('resultados').checked = d.ajustes.resultados && !d.ajustes.abierta;
  $('subida').checked = d.ajustes.subida;
  $('total').textContent = d.usados;
  $('total-t').textContent = tarjetas ? `de ${tarjetas} tarjetas ya votaron` : 'votos';
  $('oculto').hidden = conVotos;
  $('sin-participantes').hidden = d.participantes.length > 0;

  const fila = (p, maximo) => {
    const nombre = crear('input', { className: 'campo', value: p.nombre, maxLength: 80, ariaLabel: 'Nombre' });
    nombre.onchange = () => accion(() => pedir('PATCH', `/admin/participantes/${p.id}`, { nombre: nombre.value }));
    nombre.onkeydown = (e) => { if (e.key === 'Enter') nombre.blur(); };
    const relleno = crear('i');
    relleno.style.width = `${(p.votos / maximo) * 100}%`;
    const borrar = crear('button', { className: 'quitar', textContent: 'Borrar', ariaLabel: `Borrar a ${p.nombre}` });
    borrar.onclick = () => {
      const extra = p.votos === 0 ? '' : ' También se pierden los votos que tenga.';
      if (confirm(`¿Borrar la foto de ${p.nombre}?${extra} No se puede deshacer.`)) {
        accion(() => pedir('DELETE', `/admin/participantes/${p.id}`));
      }
    };
    return crear('li', {},
      crear('img', { src: `/api/fotos/${p.id}?m=1`, alt: '' }),
      conVotos ? crear('div', {}, nombre, crear('div', { className: 'barra' }, relleno)) : nombre,
      selectorSexo(p.sexo, (sexo) => accion(() => pedir('PATCH', `/admin/participantes/${p.id}`, { sexo }))),
      crear('span', { className: 'cuenta', textContent: conVotos ? plural(p.votos) : '' }),
      borrar);
  };
  $('participantes').replaceChildren(...[
    [null, 'Falta elegir varón o dama (no salen en la web)'], ['m', 'Varones'], ['f', 'Damas'],
  ].flatMap(([sexo, titulo]) => {
    const grupo = d.participantes.filter((p) => p.sexo === sexo);
    const maximo = Math.max(1, ...grupo.map((p) => p.votos ?? 0));
    return grupo.length ? [crear('h3', { textContent: titulo }), ...grupo.map((p) => fila(p, maximo))] : [];
  }));

  const { abierta, resultados } = d.ajustes;
  $('resultados-t').textContent = abierta ? 'Cierra la votación y muestra a los ganadores.'
    : resultados ? 'Todos ven a los ganadores en la web.' : 'Muestra a los ganadores en la web.';
  $('detalle-nota').textContent = abierta ? 'Se ve al cerrar la votación.'
    : d.detalle.length ? 'Solo lo ves tú. Los números no indican quién es ni el orden en que votó.' : 'Todavía no hay votos.';
  $('detalle').hidden = !d.detalle?.length;
  $('detalle').tBodies[0].replaceChildren(...(d.detalle ?? []).map((v, i) => crear('tr', {},
    ...[`Votante ${i + 1}`, v.ella ?? 'Sin voto', v.el ?? 'Sin voto'].map((textContent) => crear('td', { textContent })))));

  $('lotes').replaceChildren(...d.lotes.map((l) => {
    const cuantas = l.total === 1 ? '1 tarjeta' : `${l.total} tarjetas`;
    const eliminar = crear('button', { className: 'quitar', textContent: 'Eliminar', ariaLabel: `Eliminar el lote ${l.lote}` });
    eliminar.onclick = () => {
      if (confirm(`¿Eliminar el lote ${l.lote} (${cuantas})? Las que ya imprimiste dejan de servir. Los votos ya hechos se mantienen. No se puede deshacer.`)) {
        accion(() => pedir('DELETE', `/admin/codigos/lote/${l.lote}`));
      }
    };
    return crear('li', {}, `Lote ${l.lote}: ${cuantas}`, crear('div', {},
      crear('a', { className: 'boton linea', href: `/tarjetas?lote=${l.lote}`, target: '_blank', textContent: 'Imprimir' }),
      eliminar));
  }));
}

// ---------- sesión y ajustes ----------
$('login').onsubmit = async (e) => {
  e.preventDefault();
  $('l-error').textContent = '';
  try {
    await pedir('POST', '/login', { clave: $('clave').value });
    $('clave').value = '';
    await refrescar(true);
  } catch (err) { $('l-error').textContent = err.message; }
};
$('salir').onclick = () => accion(() => pedir('POST', '/logout'));
for (const id of ['abierta', 'resultados', 'subida']) {
  $(id).onchange = () => {
    const valor = $(id).checked;
    if (id === 'resultados' && valor && $('abierta').checked
      && !confirm('Se cierra la votación y todos ven a los ganadores en la web. ¿Seguir?')) {
      $(id).checked = false;
      return;
    }
    accion(() => pedir('PATCH', '/admin/ajustes', { [id]: valor }));
  };
}
$('generar').onsubmit = (e) => {
  e.preventDefault();
  const cantidad = Number($('cantidad').value);
  $('cantidad').value = '';
  accion(() => pedir('POST', '/admin/codigos', { cantidad }));
};
$('reiniciar').onclick = () => {
  if (confirm('¿Poner todos los votos en cero? No se puede deshacer.')) {
    accion(() => pedir('POST', '/admin/reiniciar', {}));
  }
};

// ---------- subida ----------
let cola = [];

async function agregar(archivos) {
  $('error').textContent = '';
  const fallidas = [];
  for (const a of archivos) {
    try {
      const item = await preparar(a);
      const deArchivo = a.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      // "IMG 1234", "image" o lo que ponga el teléfono no son nombres de persona
      item.nombre = matchMedia('(pointer: coarse)').matches || /\d|^(image|imagen|foto|photo)$/i.test(deArchivo) ? '' : deArchivo;
      cola.push(item);
    } catch { fallidas.push(a.name); }
  }
  pintarCola();
  if (fallidas.length) {
    $('error').textContent = `No se pudo leer: ${fallidas.join(', ')}. Usa JPG o PNG (el HEIC de iPhone no abre en todos los navegadores).`;
    scrollTo({ top: 0 });
  }
}

function pintarCola() {
  $('cola').hidden = !cola.length;
  $('subir').textContent = cola.length === 1 ? 'Subir foto' : `Subir ${cola.length} fotos`;
  $('pendientes').replaceChildren(...cola.map((item) => {
    const nombre = crear('input', {
      className: 'campo', value: item.nombre, required: true, maxLength: 80,
      placeholder: 'Nombre', ariaLabel: 'Nombre de la persona',
    });
    nombre.oninput = () => { item.nombre = nombre.value; };
    const sexo = selectorSexo(item.sexo, (v) => { item.sexo = v; });
    const quitar = crear('button', { type: 'button', className: 'quitar', textContent: 'Quitar' });
    quitar.onclick = () => { cola = cola.filter((x) => x !== item); pintarCola(); };
    return crear('li', {}, crear('img', { src: 'data:image/jpeg;base64,' + item.miniatura, alt: '' }), nombre, sexo, quitar);
  }));
}

for (const id of ['camara', 'archivos']) {
  $(id).onchange = async (e) => {
    const archivos = [...e.target.files];
    e.target.value = '';
    await agregar(archivos);
    // Directo a escribir el nombre de la foto recién sacada
    if (id === 'camara') $('pendientes').lastElementChild?.querySelector('input').focus();
  };
}
const zona = $('soltar');
zona.ondragover = (e) => { e.preventDefault(); zona.classList.add('encima'); };
zona.ondragleave = () => zona.classList.remove('encima');
zona.ondrop = (e) => {
  e.preventDefault();
  zona.classList.remove('encima');
  agregar([...e.dataTransfer.files]);
};

$('cola').onsubmit = (e) => {
  e.preventDefault();
  accion(async () => {
    $('subir').disabled = true;
    try {
      // De a una: si algo falla, las que faltan siguen en la cola
      while (cola.length) {
        $('subir').textContent = `Subiendo, quedan ${cola.length}…`;
        await pedir('POST', '/admin/participantes', cola[0]);
        cola.shift();
      }
    } finally {
      $('subir').disabled = false;
      pintarCola();
    }
  });
};

mostrar(false);
refrescar(true);
setInterval(() => { if (!document.hidden && !$('panel').hidden) refrescar(); }, 10000);
