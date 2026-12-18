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
-- Voto anónimo: aquí solo queda si el QR se usó, nunca a quién votó.
CREATE TABLE IF NOT EXISTS codigos (
  codigo text PRIMARY KEY,
  lote int NOT NULL
);
-- Cada tarjeta vale un voto por categoría: m = varones, f = damas
ALTER TABLE codigos ADD COLUMN IF NOT EXISTS usado_m boolean NOT NULL DEFAULT false;
ALTER TABLE codigos ADD COLUMN IF NOT EXISTS usado_f boolean NOT NULL DEFAULT false;
-- NULL = foto cargada antes de existir las categorías: no sale en la web hasta elegirla
ALTER TABLE participantes ADD COLUMN IF NOT EXISTS sexo text CHECK (sexo IN ('m', 'f'));
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = 'codigos' AND column_name = 'usado') THEN
    UPDATE codigos SET usado_m = usado, usado_f = usado;
    ALTER TABLE codigos DROP COLUMN usado;
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS ajustes (
  id int PRIMARY KEY CHECK (id = 1),
  abierta boolean NOT NULL DEFAULT false,
  resultados boolean NOT NULL DEFAULT false
);
-- Detalle para el admin: "Votante 1 votó a Ana y a Beto". El votante es un código cifrado
-- e irreconocible, no el del QR. No agregar hora, IP ni orden de llegada: delatarían a la persona.
CREATE TABLE IF NOT EXISTS papeletas (
  votante text PRIMARY KEY,
  m uuid REFERENCES participantes(id) ON DELETE SET NULL,
  f uuid REFERENCES participantes(id) ON DELETE SET NULL
);
-- Galería libre de la fiesta: no guarda quién subió cada foto
CREATE TABLE IF NOT EXISTS recuerdos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  foto bytea NOT NULL,
  miniatura bytea NOT NULL,
  creado timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE ajustes ADD COLUMN IF NOT EXISTS subida boolean NOT NULL DEFAULT true;
-- Firma la sesión del admin; se crea sola, distinta en cada base
ALTER TABLE ajustes ADD COLUMN IF NOT EXISTS secreto text NOT NULL
  DEFAULT gen_random_uuid()::text || gen_random_uuid()::text;
INSERT INTO ajustes (id) VALUES (1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS intentos (ip text NOT NULL, creado timestamptz NOT NULL DEFAULT now());
`;

let conexion;
const URL_BASE = process.env.DATABASE_URL || process.env.POSTGRES_URL;

async function conectar() {
  if (URL_BASE) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: URL_BASE, max: 5 });
    pool.on('error', (e) => console.error('Postgres:', e.message));
    await pool.query(ESQUEMA);
    return pool;
  }
  if (process.env.VERCEL) throw Object.assign(new Error('Falta DATABASE_URL'), { aviso: 'Falta conectar la base de datos en Vercel.' });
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
