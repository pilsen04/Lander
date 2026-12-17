// Postgres en producción (DATABASE_URL); en local, PGlite guardado en .datos
const ESQUEMA = `
SELECT pg_advisory_xact_lock(20261217);
CREATE TABLE IF NOT EXISTS participantes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre text NOT NULL,
  foto bytea NOT NULL,
  miniatura bytea NOT NULL,
  votos int NOT NULL DEFAULT 0,
  creado timestamptz NOT NULL DEFAULT now()
);
-- Voto anónimo: el QR solo recuerda si se usó y la foto solo suma un contador.
-- No agregar hora, IP ni ninguna columna que una las dos cosas.
CREATE TABLE IF NOT EXISTS codigos (
  codigo text PRIMARY KEY,
  lote int NOT NULL,
  usado boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS ajustes (
  id int PRIMARY KEY CHECK (id = 1),
  abierta boolean NOT NULL DEFAULT false,
  resultados boolean NOT NULL DEFAULT false
);
INSERT INTO ajustes (id) VALUES (1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS intentos (ip text NOT NULL, creado timestamptz NOT NULL DEFAULT now());
`;

let conexion;

async function conectar() {
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
    pool.on('error', (e) => console.error('Postgres:', e.message));
    await pool.query(ESQUEMA);
    return pool;
  }
  if (process.env.VERCEL) throw new Error('Falta DATABASE_URL en Vercel');
  const paquete = '@electric-sql/pglite'; // en variable para que Vercel no lo empaquete
  const { PGlite } = await import(paquete);
  const db = new PGlite(process.env.DATOS ?? '.datos');
  await db.exec(ESQUEMA);
  return db;
}

export async function q(sql, params = []) {
  conexion ??= conectar().catch((e) => {
    conexion = undefined; // que el próximo pedido reintente
    throw e;
  });
  return (await (await conexion).query(sql, params)).rows;
}

// Todo o nada: si fn falla, no queda nada escrito
export async function transaccion(fn) {
  await q('SELECT 1'); // asegura conexión y tablas
  const db = await conexion;
  const con = (c) => async (sql, params = []) => (await c.query(sql, params)).rows;
  if (db.transaction) return db.transaction((tx) => fn(con(tx))); // PGlite
  const cliente = await db.connect();
  try {
    await cliente.query('BEGIN');
    const r = await fn(con(cliente));
    await cliente.query('COMMIT');
    cliente.release();
    return r;
  } catch (e) {
    await cliente.query('ROLLBACK').then(() => cliente.release(), (err) => cliente.release(err));
    throw e;
  }
}
