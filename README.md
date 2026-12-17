# Votación Lander

Galería de fotos con voto anónimo: un QR personal, un voto. `/` es la web pública y `/admin` el panel.

## Local

1. `npm install`
2. Copiar `.env.example` a `.env` y completar `ADMIN_PASSWORD` y `SESSION_SECRET`
3. `npm run dev` y abrir http://localhost:3100

Sin `DATABASE_URL` usa una base embebida en `.datos`. Pruebas: `npm test`.

## Vercel

1. Importar el repositorio en Vercel.
2. Storage, Neon (Postgres): crea `DATABASE_URL` sola.
3. Settings, Environment Variables: `ADMIN_PASSWORD` y `SESSION_SECRET`.
4. Desplegar. Las tablas se crean solas y las fotos se guardan en la misma base.

## QR y anonimato

- En el panel se generan las tarjetas y se imprimen **desde la web publicada** (el QR lleva la dirección desde donde se imprime).
- Cada QR abre `/#v=CODIGO` y vale un voto, en cualquier teléfono.
- La base guarda por un lado qué QR se usó y por otro un contador por foto. No hay hora, IP ni dato que los una.
- Con la votación abierta nadie ve conteos por foto, ni el admin.
- Para que sea anónimo de verdad, repartir las tarjetas al azar y sin lista.
- Después de las pruebas, usar "Reiniciar votación".
