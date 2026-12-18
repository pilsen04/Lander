// Reduce las fotos en el navegador: cargan rápido en el evento y entran en el límite
// de Vercel (4,5 MB). Al volver a dibujarlas también se pierde la ubicación GPS.
function reducir(mapa, lado, calidad) {
  const k = Math.min(1, lado / Math.max(mapa.width, mapa.height));
  const c = document.createElement('canvas');
  c.width = Math.round(mapa.width * k);
  c.height = Math.round(mapa.height * k);
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; // los PNG con transparencia no quedan negros
  x.fillRect(0, 0, c.width, c.height);
  x.drawImage(mapa, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', calidad).split(',')[1];
}

export async function preparar(archivo) {
  const mapa = await createImageBitmap(archivo, { imageOrientation: 'from-image' });
  const r = { foto: reducir(mapa, 1500, 0.84), miniatura: reducir(mapa, 640, 0.78) };
  mapa.close();
  return r;
}
