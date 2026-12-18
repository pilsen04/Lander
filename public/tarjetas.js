import qrcode from './qrcode.mjs'; // qrcode-generator 2.0.4, licencia MIT

const $ = (id) => document.getElementById(id);
const crear = (etiqueta, props = {}, ...hijos) => {
  const e = Object.assign(document.createElement(etiqueta), props);
  e.append(...hijos);
  return e;
};

function dibujarQR(texto) {
  const qr = qrcode(0, 'M');
  qr.addData(texto);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  svg.setAttribute('viewBox', `-4 -4 ${n + 8} ${n + 8}`); // margen blanco que piden los lectores
  svg.setAttribute('shape-rendering', 'crispEdges');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

const lote = new URLSearchParams(location.search).get('lote') ?? '';
const r = await fetch(`/api/admin/codigos?lote=${encodeURIComponent(lote)}`).catch(() => null);
const datos = await r?.json().catch(() => null);
if (!r?.ok) {
  $('info').textContent = datos?.error ?? 'No se pudo conectar.';
} else {
  const { codigos } = datos;
  $('info').textContent = codigos.length
    ? `Lote ${lote}: ${codigos.length === 1 ? '1 tarjeta' : `${codigos.length} tarjetas`}. Los QR abren ${location.origin}. Al imprimir, usa A4 sin márgenes y activa los gráficos de fondo.`
    : 'Este lote no tiene tarjetas.';
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    $('aviso').textContent = 'Estás en tu computadora: estos QR no abren en un teléfono. Para el evento, imprímelas desde la web publicada.';
  }
  for (let i = 0; i < codigos.length; i += 9) {
    $('hojas').append(crear('div', { className: 'hoja' }, ...codigos.slice(i, i + 9).map((c) =>
      crear('div', { className: 'tarjeta' },
        crear('h2', { textContent: 'Vota por el mejor outfit de la noche' }),
        dibujarQR(`${location.origin}/#v=${c}`),
        crear('p', { textContent: 'Escanea y vota por uno de ellos y una de ellas. Es anónimo.' }),
        crear('p', { className: 'firma', textContent: 'Con cariño, Landerito' })))));
  }
  $('imprimir').hidden = !codigos.length;
  $('imprimir').onclick = () => print();
}
