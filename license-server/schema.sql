CREATE TABLE IF NOT EXISTS licencias (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    codigo_activacion TEXT UNIQUE NOT NULL,
    nombre_kiosco TEXT NOT NULL,
    telefono TEXT DEFAULT '',
    hwid TEXT UNIQUE DEFAULT NULL,
    hostname TEXT DEFAULT NULL,
    estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE', 'ACTIVA', 'SUSPENDIDA')),
    vence_el TEXT NOT NULL,
    ultima_verificacion TEXT DEFAULT NULL,
    notas TEXT DEFAULT '',
    creado_el TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_licencias_hwid ON licencias(hwid);
CREATE INDEX IF NOT EXISTS idx_licencias_codigo ON licencias(codigo_activacion);
