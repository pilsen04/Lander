# Votación Lander

Galería de fotos con voto anónimo: cada QR vale un voto para varones y otro para damas. `/` es la web pública, `/fotos` la galería libre de la fiesta y `/admin` el panel.

## Local

1. `npm install`
2. `npm run dev` y abrir http://localhost:3100

Sin `DATABASE_URL` usa una base embebida en `.datos`. Pruebas: `npm test`.

## Vercel

1. Importar el repositorio en Vercel.
2. Storage, Neon (Postgres): crea `DATABASE_URL` sola.
3. Volver a desplegar. Las tablas se crean solas y las fotos se guardan en la misma base.

La clave del panel está cifrada en `api/index.js`. Para usar otra, cargar `ADMIN_PASSWORD` en Vercel.

## QR y anonimato

- En el panel se generan las tarjetas y se imprimen **desde la web publicada** (el QR lleva la dirección desde donde se imprime).
- Cada QR abre `/#v=CODIGO` y vale un voto por categoría, en cualquier teléfono.
- La base guarda por un lado en qué categorías se usó cada QR y por otro un contador por foto. No hay hora, IP ni dato que los una.
- Con la votación abierta nadie ve conteos por foto, ni el admin.
- Para que sea anónimo de verdad, repartir las tarjetas al azar y sin lista.
- Después de las pruebas, usar "Reiniciar votación".
