import Database from 'better-sqlite3';
import path from 'path';
import { app } from 'electron';
import fs from 'fs';

// Usamos v2 para evitar cualquier conflicto con bases de datos previas
const dbPath = path.join(app.getPath('appData'), 'KioscoApp', 'kiosco_v2.db');
const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
}

export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function getBackupDir(): string {
    const dir = path.join(dbDir, 'backups');
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
}

export async function exportDatabaseBackup(destPath: string): Promise<{ filePath: string; size: number }> {
    const targetDir = path.dirname(destPath);
    if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
    }
    await db.backup(destPath);
    const stat = fs.statSync(destPath);
    return { filePath: destPath, size: stat.size };
}

export async function createAutoDailyBackup(): Promise<string | null> {
    try {
        const backupDir = getBackupDir();
        const nowAR = new Date(Date.now() - 3 * 60 * 60 * 1000);
        const dateStr = nowAR.toISOString().slice(0, 10);
        const fileName = `kiosco_backup_${dateStr}.db`;
        const destPath = path.join(backupDir, fileName);

        if (!fs.existsSync(destPath)) {
            await db.backup(destPath);
            // Mantener los últimos 7 respaldos diarios
            const files = fs.readdirSync(backupDir)
                .filter(f => /^kiosco_backup_\d{4}-\d{2}-\d{2}\.db$/.test(f))
                .sort()
                .reverse();
            for (const old of files.slice(7)) {
                try { fs.unlinkSync(path.join(backupDir, old)); } catch { /* ignore */ }
            }
        }
        return destPath;
    } catch (e) {
        console.error('Error creando respaldo automático:', e);
        return null;
    }
}

export function getBackupInfo(): { folder: string; lastBackup: string | null; count: number } {
    const folder = getBackupDir();
    try {
        const files = fs.readdirSync(folder)
            .filter(f => f.endsWith('.db'))
            .sort()
            .reverse();
        return {
            folder,
            lastBackup: files[0] || null,
            count: files.length,
        };
    } catch {
        return { folder, lastBackup: null, count: 0 };
    }
}

export function initDb() {
    db.exec(`
        -- 1. Categorías
        CREATE TABLE IF NOT EXISTS categorias (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nombre TEXT NOT NULL UNIQUE
        );

        -- 2. Productos
        CREATE TABLE IF NOT EXISTS productos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            codigo_barras TEXT UNIQUE NOT NULL,
            nombre TEXT NOT NULL,
            precio REAL NOT NULL,
            precio_costo REAL DEFAULT 0,
            stock REAL DEFAULT 0,
            categoria_id INTEGER,
            es_por_kilo INTEGER DEFAULT 0,
            precio_por_kilo REAL DEFAULT 0,
            marca TEXT,
            imagen_url TEXT,
            descripcion TEXT,
            fuente_datos TEXT,
            fecha_creacion DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (categoria_id) REFERENCES categorias(id)
        );

        -- 3. Sesiones de Caja
        CREATE TABLE IF NOT EXISTS sesiones_caja (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            monto_inicial REAL NOT NULL,
            monto_final_efectivo REAL DEFAULT 0,
            monto_final_otros REAL DEFAULT 0,
            fecha_apertura DATETIME DEFAULT CURRENT_TIMESTAMP,
            fecha_cierre DATETIME,
            estado TEXT DEFAULT 'ABIERTA' CHECK (estado IN ('ABIERTA', 'CERRADA'))
        );

        -- 4. Ventas
        CREATE TABLE IF NOT EXISTS ventas (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            total REAL NOT NULL,
            cantidad_items INTEGER NOT NULL,
            metodo_pago TEXT NOT NULL, -- EFECTIVO, OTROS, FIADO, MIXTO
            sesion_id INTEGER NOT NULL,
            cliente_id INTEGER DEFAULT NULL,
            monto_efectivo REAL DEFAULT NULL,
            monto_otros REAL DEFAULT NULL,
            monto_fiado REAL DEFAULT 0,
            fecha DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (sesion_id) REFERENCES sesiones_caja(id)
        );

        -- 5. Detalles de Venta
        CREATE TABLE IF NOT EXISTS venta_detalles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            venta_id INTEGER NOT NULL,
            producto_id INTEGER DEFAULT NULL,
            nombre TEXT NOT NULL,
            precio REAL NOT NULL,
            costo_unitario REAL DEFAULT 0,
            cantidad REAL NOT NULL,
            subtotal REAL NOT NULL,
            FOREIGN KEY (venta_id) REFERENCES ventas(id) ON DELETE CASCADE
        );

        -- 6. Clientes
        CREATE TABLE IF NOT EXISTS clientes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nombre TEXT NOT NULL,
            saldo REAL DEFAULT 0,
            telefono TEXT
        );

        -- 7. Movimientos Manuales
        CREATE TABLE IF NOT EXISTS movimientos_caja (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tipo TEXT NOT NULL, -- ENTRADA, SALIDA
            categoria TEXT NOT NULL,
            monto REAL NOT NULL,
            descripcion TEXT,
            metodo_pago TEXT DEFAULT 'EFECTIVO',
            sesion_id INTEGER NOT NULL,
            fecha DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (sesion_id) REFERENCES sesiones_caja(id)
        );
        -- 8. Proveedores
        CREATE TABLE IF NOT EXISTS proveedores (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nombre TEXT NOT NULL,
            contacto TEXT,
            telefono TEXT,
            email TEXT,
            direccion TEXT,
            notas TEXT,
            fecha_creacion DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        -- 9. Relación Producto-Proveedor (Muchos a Muchos)
        CREATE TABLE IF NOT EXISTS producto_proveedor (
            producto_id INTEGER NOT NULL,
            proveedor_id INTEGER NOT NULL,
            PRIMARY KEY (producto_id, proveedor_id),
            FOREIGN KEY (producto_id) REFERENCES productos(id) ON DELETE CASCADE,
            FOREIGN KEY (proveedor_id) REFERENCES proveedores(id) ON DELETE CASCADE
        );

        -- Índices para velocidad
        CREATE INDEX IF NOT EXISTS idx_prod_codigo ON productos(codigo_barras);
        CREATE INDEX IF NOT EXISTS idx_ventas_sesion ON ventas(sesion_id);
        CREATE INDEX IF NOT EXISTS idx_pp_prod ON producto_proveedor(producto_id);
        CREATE INDEX IF NOT EXISTS idx_pp_prov ON producto_proveedor(proveedor_id);

        -- Datos iniciales
        INSERT OR IGNORE INTO categorias (nombre) VALUES 
        ('Golosinas'), ('Bebidas'), ('Fiambres'), ('Almacén'), 
        ('Lácteos'), ('Limpieza'), ('Cigarrillos'), ('Varios');
    `);

    // Migraciones automáticas para tablas existentes
    try {
        db.exec("ALTER TABLE movimientos_caja ADD COLUMN metodo_pago TEXT DEFAULT 'EFECTIVO'");
    } catch (e) { /* Ya existe */ }

    try { db.exec("ALTER TABLE productos ADD COLUMN marca TEXT"); } catch (e) { /* Ya existe */ }
    try { db.exec("ALTER TABLE productos ADD COLUMN imagen_url TEXT"); } catch (e) { /* Ya existe */ }
    try { db.exec("ALTER TABLE productos ADD COLUMN descripcion TEXT"); } catch (e) { /* Ya existe */ }
    try { db.exec("ALTER TABLE productos ADD COLUMN fuente_datos TEXT"); } catch (e) { /* Ya existe */ }
    try { db.exec("ALTER TABLE ventas ADD COLUMN monto_efectivo REAL DEFAULT NULL"); } catch (e) { /* Ya existe */ }
    try { db.exec("ALTER TABLE ventas ADD COLUMN monto_otros REAL DEFAULT NULL"); } catch (e) { /* Ya existe */ }
    try { db.exec("ALTER TABLE ventas ADD COLUMN monto_fiado REAL DEFAULT 0"); } catch (e) { /* Ya existe */ }
    try { db.exec("ALTER TABLE venta_detalles ADD COLUMN producto_id INTEGER DEFAULT NULL"); } catch (e) { /* Ya existe */ }
    try { db.exec("CREATE INDEX IF NOT EXISTS idx_vd_producto ON venta_detalles(producto_id)"); } catch (e) { /* Ya existe */ }

    console.log("Base de Datos v2 Inicializada en:", dbPath);
}

function getPeriodStart(period: string): string {
    const map: Record<string, string> = {
        today: "date('now', '-3 hours')",
        week:  "date('now', '-3 hours', '-6 days')",
        month: "date('now', '-3 hours', 'start of month')",
    };
    return map[period] ?? "'2000-01-01'";
}

const PRODUCT_SELECT = `
    SELECT p.*, COALESCE(c.nombre, 'Varios') as categoria,
    (SELECT GROUP_CONCAT(prov.nombre, ', ') FROM proveedores prov JOIN producto_proveedor pp ON prov.id = pp.proveedor_id WHERE pp.producto_id = p.id) as proveedores
    FROM productos p 
    LEFT JOIN categorias c ON p.categoria_id = c.id
`;

export const dbService = {
    // ── Productos ──
    getProducts: () => db.prepare(`${PRODUCT_SELECT} ORDER BY p.nombre`).all(),
    
    getProductByBarcode: (barcode: string) => db.prepare(`${PRODUCT_SELECT} WHERE p.codigo_barras = ?`).get(barcode),

    searchProducts: (query: string) => {
        const exact = db.prepare(`${PRODUCT_SELECT} WHERE p.codigo_barras = ?`).get(query);
        if (exact) return [exact];
        return db.prepare(`${PRODUCT_SELECT} WHERE p.nombre LIKE ? OR p.marca LIKE ? ORDER BY p.nombre LIMIT 20`).all(`%${query}%`, `%${query}%`);
    },

    saveProduct: (p: any) => {
        try {
            if (p.id) {
                db.prepare(`
                    UPDATE productos 
                    SET codigo_barras=?, nombre=?, precio=?, precio_costo=?, stock=?, categoria_id=?, es_por_kilo=?, precio_por_kilo=?, marca=?, imagen_url=?, descripcion=?, fuente_datos=? 
                    WHERE id=?
                `).run(
                    p.codigo_barras, 
                    p.nombre, 
                    p.precio, 
                    p.precio_costo, 
                    p.stock, 
                    p.categoria_id, 
                    p.es_por_kilo, 
                    p.precio_por_kilo, 
                    p.marca || null, 
                    p.imagen_url || null, 
                    p.descripcion || null, 
                    p.fuente_datos || null, 
                    p.id
                );
                return { id: p.id, updated: true };
            } else {
                const res = db.prepare(`
                    INSERT INTO productos (codigo_barras, nombre, precio, precio_costo, stock, categoria_id, es_por_kilo, precio_por_kilo, marca, imagen_url, descripcion, fuente_datos) 
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
                `).run(
                    p.codigo_barras, 
                    p.nombre, 
                    p.precio, 
                    p.precio_costo, 
                    p.stock, 
                    p.categoria_id, 
                    p.es_por_kilo, 
                    p.precio_por_kilo, 
                    p.marca || null, 
                    p.imagen_url || null, 
                    p.descripcion || null, 
                    p.fuente_datos || null
                );
                return { id: Number(res.lastInsertRowid), updated: false };
            }
        } catch (err: any) {
            if (typeof err?.message === 'string' && err.message.includes('UNIQUE constraint failed: productos.codigo_barras')) {
                throw new Error(`Ya existe un producto con el código de barras "${p.codigo_barras}".`);
            }
            throw err;
        }
    },

    deleteProduct: (id: number) => db.prepare('DELETE FROM productos WHERE id = ?').run(id),

    getLastClosingAmount: () => {
        const row = db.prepare("SELECT monto_final_efectivo FROM sesiones_caja WHERE estado = 'CERRADA' ORDER BY fecha_cierre DESC LIMIT 1").get() as { monto_final_efectivo: number } | undefined;
        return row?.monto_final_efectivo ?? null;
    },

    // ── Categorías ──
    getCategories: () => db.prepare('SELECT * FROM categorias ORDER BY nombre').all(),
    addCategory: (nombre: string) => {
        db.prepare('INSERT OR IGNORE INTO categorias (nombre) VALUES (?)').run(nombre);
        const row = db.prepare('SELECT id FROM categorias WHERE nombre = ?').get(nombre) as { id: number } | undefined;
        return row?.id ?? 0;
    },

    // ── Caja ──
    getSessionStatus: () => db.prepare("SELECT * FROM sesiones_caja WHERE estado = 'ABIERTA' ORDER BY id DESC LIMIT 1").get(),
    openCaja: (monto: number) => {
        const txn = db.transaction(() => {
            const abierta = db.prepare("SELECT id FROM sesiones_caja WHERE estado = 'ABIERTA' LIMIT 1").get();
            if (abierta) {
                throw new Error('Ya hay una caja abierta. Cerrala antes de abrir una nueva.');
            }
            const res = db.prepare("INSERT INTO sesiones_caja (monto_inicial, estado, fecha_apertura) VALUES (?, 'ABIERTA', datetime('now','-3 hours'))").run(monto);
            return { id: Number(res.lastInsertRowid) };
        });
        return txn();
    },
    closeCaja: (id: number, ef: number, ot: number) => {
        db.prepare("UPDATE sesiones_caja SET monto_final_efectivo=?, monto_final_otros=?, fecha_cierre=datetime('now','-3 hours'), estado='CERRADA' WHERE id=?").run(ef, ot, id);
        return { success: true };
    },

    getCajaActual: (sid: number) => {
        try {
            const s = db.prepare("SELECT monto_inicial FROM sesiones_caja WHERE id = ?").get(sid) as any;
            if (!s) return { efectivo: 0, otros: 0 };
            
            const v_ef = db.prepare(`
                SELECT SUM(
                    CASE
                        WHEN monto_efectivo IS NOT NULL THEN monto_efectivo
                        WHEN UPPER(metodo_pago) = 'EFECTIVO' THEN total - COALESCE(monto_fiado, 0)
                        ELSE 0
                    END
                ) as t FROM ventas WHERE sesion_id = ?
            `).get(sid) as any;
            const v_ot = db.prepare(`
                SELECT SUM(
                    CASE
                        WHEN monto_otros IS NOT NULL THEN monto_otros
                        WHEN UPPER(metodo_pago) = 'OTROS' THEN total - COALESCE(monto_fiado, 0)
                        ELSE 0
                    END
                ) as t FROM ventas WHERE sesion_id = ?
            `).get(sid) as any;
            
            // Usamos una subconsulta o COALESCE para manejar la posible ausencia de la columna en versiones viejas de la DB antes del reinicio
            let ef_mov_val = 0;
            let ot_mov_val = 0;
            try {
                const m_ef = db.prepare("SELECT SUM(CASE WHEN tipo='ENTRADA' THEN monto ELSE -monto END) as t FROM movimientos_caja WHERE sesion_id = ? AND UPPER(metodo_pago) = 'EFECTIVO'").get(sid) as any;
                ef_mov_val = m_ef?.t || 0;
                const m_ot = db.prepare("SELECT SUM(CASE WHEN tipo='ENTRADA' THEN monto ELSE -monto END) as t FROM movimientos_caja WHERE sesion_id = ? AND UPPER(metodo_pago) = 'OTROS'").get(sid) as any;
                ot_mov_val = m_ot?.t || 0;
            } catch (e) {
                // Si falla por falta de columna, sumamos todo a efectivo por defecto
                const m_all = db.prepare("SELECT SUM(CASE WHEN tipo='ENTRADA' THEN monto ELSE -monto END) as t FROM movimientos_caja WHERE sesion_id = ?").get(sid) as any;
                ef_mov_val = m_all?.t || 0;
            }

            return {
                efectivo: (s.monto_inicial || 0) + (v_ef?.t || 0) + ef_mov_val,
                otros: (v_ot?.t || 0) + ot_mov_val
            };
        } catch (e) {
            console.error("Error en getCajaActual:", e);
            return { efectivo: 0, otros: 0 };
        }
    },

    getTotalesSugeridos: (sid: number) => {
        try {
            return dbService.getCajaActual(sid); // Ahora son lo mismo conceptualmente para el cierre
        } catch (e) {
            return { efectivo: 0, otros: 0 };
        }
    },

    getSalesForSession: (sid: number) => db.prepare("SELECT * FROM ventas WHERE sesion_id = ? ORDER BY fecha DESC").all(sid),
    getSaleDetails: (vid: number) => db.prepare("SELECT * FROM venta_detalles WHERE venta_id = ?").all(vid),

    // ── Ventas ──
    createSale: (
        total: number,
        itemsCount: number,
        method: string,
        sid: number,
        cid: number | null,
        items: any[],
        montoFiado: number = 0,
        pagos?: { efectivo?: number; otros?: number; fiado?: number }
    ) => {
        const txn = db.transaction(() => {
            const sesionAbierta = db.prepare("SELECT id FROM sesiones_caja WHERE id = ? AND estado = 'ABIERTA'").get(sid);
            if (!sesionAbierta) {
                throw new Error('La sesión de caja no está abierta.');
            }
            const methodUpper = (method || '').toUpperCase();
            let efVal = 0;
            let otVal = 0;
            let fiadoVal = 0;
            let finalMethod = methodUpper || 'EFECTIVO';

            if (pagos) {
                efVal = Math.max(0, Math.round((pagos.efectivo || 0) * 100) / 100);
                otVal = Math.max(0, Math.round((pagos.otros || 0) * 100) / 100);
                fiadoVal = Math.max(0, Math.round((pagos.fiado || 0) * 100) / 100);
                const activeCount = [efVal > 0, otVal > 0, fiadoVal > 0].filter(Boolean).length;
                if (activeCount > 1) {
                    finalMethod = 'MIXTO';
                } else if (efVal > 0) {
                    finalMethod = 'EFECTIVO';
                } else if (otVal > 0) {
                    finalMethod = 'OTROS';
                } else if (fiadoVal > 0) {
                    finalMethod = 'FIADO';
                }
            } else {
                fiadoVal = methodUpper === 'FIADO' ? total : Math.max(0, Math.min(total, montoFiado || 0));
                if (methodUpper === 'EFECTIVO') {
                    efVal = Math.max(0, Math.round((total - fiadoVal) * 100) / 100);
                } else if (methodUpper === 'OTROS') {
                    otVal = Math.max(0, Math.round((total - fiadoVal) * 100) / 100);
                }
            }

            const res = db.prepare("INSERT INTO ventas (total, cantidad_items, metodo_pago, sesion_id, cliente_id, monto_efectivo, monto_otros, monto_fiado, fecha) VALUES (?,?,?,?,?,?,?,?,datetime('now','-3 hours'))")
                .run(total, itemsCount, finalMethod, sid, cid, efVal, otVal, fiadoVal);
            const vid = Number(res.lastInsertRowid);
            const ins = db.prepare('INSERT INTO venta_detalles (venta_id, producto_id, nombre, precio, costo_unitario, cantidad, subtotal) VALUES (?,?,?,?,?,?,?)');
            const up = db.prepare('UPDATE productos SET stock = stock - ? WHERE id = ?');
            for (const i of items) {
                const prodId = i.id && i.id > 0 ? i.id : null;
                ins.run(vid, prodId, i.nombre, i.precio, i.precio_costo || 0, i.cantidad, i.subtotal);
                if (prodId) up.run(i.cantidad, prodId);
            }
            if (cid && fiadoVal > 0) {
                db.prepare('UPDATE clientes SET saldo = saldo + ? WHERE id = ?').run(fiadoVal, cid);
            }
            return { ventaId: vid };
        });
        return txn();
    },

    // ── Reportes / Cierres de Caja ──
    getReportDetail: () => db.prepare(`
        SELECT s.*, 
        COALESCE((SELECT SUM(total) FROM ventas WHERE sesion_id = s.id), 0) as total_ventas,
        COALESCE((SELECT COUNT(*) FROM ventas WHERE sesion_id = s.id), 0) as cantidad_ventas,
        COALESCE((SELECT SUM(vd.cantidad) FROM venta_detalles vd JOIN ventas v ON vd.venta_id = v.id WHERE v.sesion_id = s.id), 0) as unidades_vendidas,
        COALESCE((SELECT SUM(CASE WHEN monto_efectivo IS NOT NULL THEN monto_efectivo WHEN UPPER(metodo_pago) = 'EFECTIVO' THEN total - COALESCE(monto_fiado, 0) ELSE 0 END) FROM ventas WHERE sesion_id = s.id), 0) as ventas_efectivo,
        COALESCE((SELECT SUM(CASE WHEN monto_otros IS NOT NULL THEN monto_otros WHEN UPPER(metodo_pago) = 'OTROS' THEN total - COALESCE(monto_fiado, 0) ELSE 0 END) FROM ventas WHERE sesion_id = s.id), 0) as ventas_otros,
        COALESCE((SELECT SUM(CASE WHEN UPPER(metodo_pago) = 'FIADO' THEN total ELSE COALESCE(monto_fiado, 0) END) FROM ventas WHERE sesion_id = s.id), 0) as ventas_fiado,
        COALESCE((SELECT SUM(monto) FROM movimientos_caja WHERE sesion_id = s.id AND UPPER(tipo) = 'ENTRADA'), 0) as entradas_manuales,
        COALESCE((SELECT SUM(monto) FROM movimientos_caja WHERE sesion_id = s.id AND UPPER(tipo) = 'SALIDA' AND categoria != 'Fiado Parcial'), 0) as salidas_manuales,
        COALESCE((SELECT SUM(monto) FROM movimientos_caja WHERE sesion_id = s.id AND UPPER(tipo) = 'ENTRADA' AND UPPER(COALESCE(metodo_pago, 'EFECTIVO')) = 'EFECTIVO'), 0) as entradas_efectivo,
        COALESCE((SELECT SUM(monto) FROM movimientos_caja WHERE sesion_id = s.id AND UPPER(tipo) = 'SALIDA' AND UPPER(COALESCE(metodo_pago, 'EFECTIVO')) = 'EFECTIVO'), 0) as salidas_efectivo,
        COALESCE((SELECT SUM(vd.costo_unitario * vd.cantidad) FROM venta_detalles vd JOIN ventas v ON vd.venta_id = v.id WHERE v.sesion_id = s.id), 0) as costo_total,
        COALESCE((SELECT SUM(vd.subtotal - (vd.costo_unitario * vd.cantidad)) FROM venta_detalles vd JOIN ventas v ON vd.venta_id = v.id WHERE v.sesion_id = s.id), 0) as ganancia,
        (SELECT COALESCE(p.nombre, vd.nombre) FROM venta_detalles vd JOIN ventas v ON vd.venta_id = v.id LEFT JOIN productos p ON p.id = vd.producto_id WHERE v.sesion_id = s.id GROUP BY COALESCE(CAST(vd.producto_id AS TEXT), LOWER(vd.nombre)) ORDER BY SUM(vd.cantidad) DESC LIMIT 1) as top_producto
        FROM sesiones_caja s
        ORDER BY CASE WHEN s.estado = 'ABIERTA' THEN 0 ELSE 1 END, COALESCE(s.fecha_cierre, s.fecha_apertura) DESC, s.id DESC
    `).all(),

    getSessionFullDetail: (sid: number) => {
        const productos = db.prepare(`
            SELECT
                COALESCE(p.nombre, vd.nombre) as nombre,
                COALESCE(c.nombre, (SELECT c2.nombre FROM productos p2 LEFT JOIN categorias c2 ON p2.categoria_id = c2.id WHERE LOWER(p2.nombre) = LOWER(vd.nombre) LIMIT 1), 'Varios') as categoria,
                COALESCE(p.es_por_kilo, (SELECT es_por_kilo FROM productos p2 WHERE LOWER(p2.nombre) = LOWER(vd.nombre) LIMIT 1), 0) as es_por_kilo,
                SUM(vd.cantidad) as cantidad_total,
                AVG(vd.precio) as precio_unitario,
                SUM(vd.subtotal) as subtotal_total,
                SUM(vd.costo_unitario * vd.cantidad) as costo_total,
                SUM(vd.subtotal - (vd.costo_unitario * vd.cantidad)) as ganancia_total
            FROM venta_detalles vd
            JOIN ventas v ON vd.venta_id = v.id
            LEFT JOIN productos p ON p.id = vd.producto_id
            LEFT JOIN categorias c ON p.categoria_id = c.id
            WHERE v.sesion_id = ?
            GROUP BY COALESCE(CAST(vd.producto_id AS TEXT), LOWER(vd.nombre))
            ORDER BY subtotal_total DESC
        `).all(sid);

        const rawVentas = db.prepare(`
            SELECT v.*, c.nombre as cliente_nombre
            FROM ventas v
            LEFT JOIN clientes c ON v.cliente_id = c.id
            WHERE v.sesion_id = ?
            ORDER BY v.fecha DESC
        `).all(sid) as any[];

        const getDetalles = db.prepare('SELECT * FROM venta_detalles WHERE venta_id = ?');
        const ventas = rawVentas.map(v => ({
            ...v,
            detalles: getDetalles.all(v.id),
        }));

        const movimientos = db.prepare(`
            SELECT * FROM movimientos_caja WHERE sesion_id = ? ORDER BY fecha DESC
        `).all(sid);

        return { productos, ventas, movimientos };
    },

    getReportMonthly: () => db.prepare(`
        SELECT strftime('%Y-%m', fecha_cierre) as periodo, 
        SUM(monto_final_efectivo) as efectivo, SUM(monto_final_otros) as otros,
        SUM((SELECT SUM(total) FROM ventas WHERE sesion_id = sesiones_caja.id)) as total_ventas,
        SUM((SELECT SUM(vd.subtotal - (vd.costo_unitario * vd.cantidad)) FROM venta_detalles vd JOIN ventas v ON vd.venta_id = v.id WHERE v.sesion_id = sesiones_caja.id)) as ganancia
        FROM sesiones_caja WHERE estado = 'CERRADA' GROUP BY periodo ORDER BY periodo DESC
    `).all(),

    // ── Clientes ──
    getClients: () => db.prepare('SELECT * FROM clientes ORDER BY nombre').all(),
    addClient: (n: string, t: string, s: number) => ({ id: Number(db.prepare('INSERT INTO clientes (nombre, telefono, saldo) VALUES (?,?,?)').run(n, t, s).lastInsertRowid) }),
    addClientDebt: (id: number, amount: number) => db.prepare('UPDATE clientes SET saldo = saldo + ? WHERE id = ?').run(amount, id),
    payClientDebt: (id: number, a: number, metodoPago: string = 'EFECTIVO') => {
        const txn = db.transaction(() => {
            const openSession = db.prepare("SELECT id FROM sesiones_caja WHERE estado = 'ABIERTA' ORDER BY id DESC LIMIT 1").get() as { id: number } | undefined;
            if (!openSession) {
                throw new Error('Debés abrir la caja antes de cobrar un fiado para que el dinero quede registrado.');
            }
            db.prepare('UPDATE clientes SET saldo = MAX(0, saldo - ?) WHERE id = ?').run(a, id);
            const client = db.prepare('SELECT nombre FROM clientes WHERE id = ?').get(id) as { nombre: string } | undefined;
            db.prepare("INSERT INTO movimientos_caja (tipo, categoria, monto, descripcion, sesion_id, metodo_pago, fecha) VALUES (?,?,?,?,?,?,datetime('now','-3 hours'))")
                .run('ENTRADA', 'Cobro Fiado', a, `Pago de deuda: ${client?.nombre || 'Cliente'}`, openSession.id, (metodoPago || 'EFECTIVO').toUpperCase());
        });
        return txn();
    },
    getClientSales: (id: number) => db.prepare("SELECT * FROM ventas WHERE cliente_id = ? AND (UPPER(metodo_pago) = 'FIADO' OR COALESCE(monto_fiado, 0) > 0) ORDER BY fecha DESC").all(id),
    deleteClient: (id: number) => {
        const txn = db.transaction(() => {
            // Desvincular ventas del cliente antes de borrarlo
            db.prepare('UPDATE ventas SET cliente_id = NULL WHERE cliente_id = ?').run(id);
            // Borrar el cliente
            db.prepare('DELETE FROM clientes WHERE id = ?').run(id);
        });
        return txn();
    },

    // ── Movimientos ──
    addMovimiento: (t: string, c: string, m: number, d: string, sid: number, p: string) => {
        const tipoUpper = (t || '').toUpperCase();
        const metodoUpper = (p || 'EFECTIVO').toUpperCase();
        if (!Number.isFinite(m) || m <= 0) {
            throw new Error('El monto del movimiento debe ser mayor a cero.');
        }
        const txn = db.transaction(() => {
            const sesionAbierta = db.prepare("SELECT id FROM sesiones_caja WHERE id = ? AND estado = 'ABIERTA'").get(sid);
            if (!sesionAbierta) {
                throw new Error('La sesión de caja no está abierta.');
            }
            if (tipoUpper === 'SALIDA') {
                const actual = dbService.getCajaActual(sid);
                const disponible = metodoUpper === 'OTROS' ? actual.otros : actual.efectivo;
                if (m > disponible + 0.001) {
                    const label = metodoUpper === 'OTROS' ? 'otros medios' : 'efectivo';
                    throw new Error(`No hay suficiente saldo en ${label} para retirar $${m.toLocaleString()} (disponible: $${Math.max(0, disponible).toLocaleString()}).`);
                }
            }
            return db.prepare("INSERT INTO movimientos_caja (tipo, categoria, monto, descripcion, sesion_id, metodo_pago, fecha) VALUES (?,?,?,?,?,?,datetime('now','-3 hours'))").run(tipoUpper, c, m, d, sid, metodoUpper);
        });
        return txn();
    },
    
    getMovimientos: (sid: number) => {
        return db.prepare(`
            SELECT id, tipo, categoria, monto, descripcion, metodo_pago, fecha FROM movimientos_caja WHERE sesion_id = ?
            UNION ALL
            SELECT id, 'VENTA' as tipo, metodo_pago as categoria, total as monto, 'Venta #' || id as descripcion, metodo_pago, fecha FROM ventas WHERE sesion_id = ?
            ORDER BY fecha DESC
        `).all(sid, sid);
    },
    clearHistory: () => {
        db.transaction(() => {
            // Borrar detalles de ventas de sesiones cerradas
            db.prepare(`
                DELETE FROM venta_detalles 
                WHERE venta_id IN (SELECT id FROM ventas WHERE sesion_id IN (SELECT id FROM sesiones_caja WHERE estado = 'CERRADA'))
            `).run();
            
            // Borrar ventas de sesiones cerradas
            db.prepare(`
                DELETE FROM ventas 
                WHERE sesion_id IN (SELECT id FROM sesiones_caja WHERE estado = 'CERRADA')
            `).run();
            
            // Borrar movimientos de sesiones cerradas
            db.prepare(`
                DELETE FROM movimientos_caja 
                WHERE sesion_id IN (SELECT id FROM sesiones_caja WHERE estado = 'CERRADA')
            `).run();
            
            // Finalmente borrar las sesiones cerradas
            db.prepare("DELETE FROM sesiones_caja WHERE estado = 'CERRADA'").run();
        })();
        return { success: true };
    },

    // ── Proveedores ──
    getSuppliers: () => db.prepare('SELECT * FROM proveedores ORDER BY nombre').all(),
    
    saveSupplier: (s: any) => {
        if (s.id) {
            db.prepare('UPDATE proveedores SET nombre=?, contacto=?, telefono=?, email=?, direccion=?, notas=? WHERE id=?')
                .run(s.nombre, s.contacto, s.telefono, s.email, s.direccion, s.notas, s.id);
            return { id: s.id, updated: true };
        } else {
            const res = db.prepare('INSERT INTO proveedores (nombre, contacto, telefono, email, direccion, notas) VALUES (?,?,?,?,?,?)')
                .run(s.nombre, s.contacto, s.telefono, s.email, s.direccion, s.notas);
            return { id: Number(res.lastInsertRowid), updated: false };
        }
    },

    deleteSupplier: (id: number) => db.prepare('DELETE FROM proveedores WHERE id = ?').run(id),

    getSuppliersByProduct: (productId: number) => {
        return db.prepare(`
            SELECT prov.* FROM proveedores prov
            JOIN producto_proveedor pp ON prov.id = pp.proveedor_id
            WHERE pp.producto_id = ?
        `).all(productId);
    },

    getProductsBySupplier: (supplierId: number) => {
        return db.prepare(`
            ${PRODUCT_SELECT}
            JOIN producto_proveedor pp ON p.id = pp.producto_id
            WHERE pp.proveedor_id = ?
            ORDER BY p.nombre
        `).all(supplierId);
    },

    updateProductSuppliers: (productId: number, supplierIds: number[]) => {
        const txn = db.transaction(() => {
            db.prepare('DELETE FROM producto_proveedor WHERE producto_id = ?').run(productId);
            const ins = db.prepare('INSERT INTO producto_proveedor (producto_id, proveedor_id) VALUES (?, ?)');
            for (const sid of supplierIds) {
                ins.run(productId, sid);
            }
        });
        return txn();
    },

    // ── Estadísticas ──
    getStatsResumen: (period: string) => {
        const from = getPeriodStart(period);
        return db.prepare(`
            SELECT
                (SELECT COUNT(*) FROM ventas WHERE date(fecha) >= ${from}) as total_ventas,
                (SELECT COALESCE(SUM(total), 0) FROM ventas WHERE date(fecha) >= ${from}) as ingresos,
                (SELECT COALESCE(AVG(total), 0) FROM ventas WHERE date(fecha) >= ${from}) as ticket_promedio,
                (SELECT COALESCE(MAX(total), 0) FROM ventas WHERE date(fecha) >= ${from}) as ticket_maximo,
                (SELECT COALESCE(AVG(cantidad_items), 0) FROM ventas WHERE date(fecha) >= ${from}) as items_promedio,
                (SELECT COALESCE(SUM(vd.cantidad), 0)
                 FROM venta_detalles vd JOIN ventas v ON vd.venta_id = v.id
                 WHERE date(v.fecha) >= ${from}) as unidades_totales,
                (SELECT COALESCE(SUM(vd.costo_unitario * vd.cantidad), 0)
                 FROM venta_detalles vd JOIN ventas v ON vd.venta_id = v.id
                 WHERE date(v.fecha) >= ${from}) as costo_mercaderia,
                (SELECT COALESCE(SUM(vd.subtotal - vd.costo_unitario * vd.cantidad), 0)
                 FROM venta_detalles vd JOIN ventas v ON vd.venta_id = v.id
                 WHERE date(v.fecha) >= ${from}) as ganancia,
                (SELECT COUNT(DISTINCT COALESCE(CAST(vd.producto_id AS TEXT), LOWER(vd.nombre)))
                 FROM venta_detalles vd JOIN ventas v ON vd.venta_id = v.id
                 WHERE date(v.fecha) >= ${from} AND COALESCE(vd.costo_unitario, 0) <= 0) as items_sin_costo,
                (SELECT COALESCE(SUM(monto), 0) FROM movimientos_caja WHERE UPPER(tipo) = 'SALIDA' AND categoria != 'Fiado Parcial' AND date(fecha) >= ${from}) as gastos_salidas,
                (SELECT COALESCE(SUM(monto), 0) FROM movimientos_caja WHERE UPPER(tipo) = 'ENTRADA' AND date(fecha) >= ${from}) as ingresos_extra,
                MAX(1, (SELECT COUNT(DISTINCT date(fecha)) FROM ventas WHERE date(fecha) >= ${from})) as dias_activos,
                (SELECT COALESCE(SUM(saldo), 0) FROM clientes WHERE saldo > 0) as deuda_clientes_total,
                (SELECT COALESCE(SUM(CASE WHEN es_por_kilo = 1 THEN precio_por_kilo * stock ELSE precio * stock END), 0) FROM productos WHERE stock > 0) as valor_inventario_venta,
                (SELECT COALESCE(SUM(precio_costo * stock), 0) FROM productos WHERE stock > 0) as valor_inventario_costo
        `).get();
    },

    getTopProductos: (period: string) => {
        const from = getPeriodStart(period);
        return db.prepare(`
            SELECT
                COALESCE(p.nombre, vd.nombre) as nombre,
                SUM(vd.cantidad) as cantidad_total,
                SUM(vd.subtotal) as ingresos_total,
                SUM(vd.costo_unitario * vd.cantidad) as costo_total,
                SUM(vd.subtotal - vd.costo_unitario * vd.cantidad) as ganancia_total,
                COUNT(DISTINCT vd.venta_id) as tickets_count,
                COALESCE(p.es_por_kilo, (SELECT es_por_kilo FROM productos WHERE LOWER(nombre) = LOWER(vd.nombre) LIMIT 1), 0) as es_por_kilo,
                COALESCE(p.stock, (SELECT stock FROM productos WHERE LOWER(nombre) = LOWER(vd.nombre) LIMIT 1), 0) as stock_actual
            FROM venta_detalles vd
            JOIN ventas v ON vd.venta_id = v.id
            LEFT JOIN productos p ON p.id = vd.producto_id
            WHERE date(v.fecha) >= ${from}
            GROUP BY COALESCE(CAST(vd.producto_id AS TEXT), LOWER(vd.nombre))
            ORDER BY cantidad_total DESC
            LIMIT 50
        `).all();
    },

    getStatsPorDia: (period: string) => {
        const from = getPeriodStart(period);
        return db.prepare(`
            SELECT
                date(v.fecha) as fecha,
                CAST(strftime('%w', v.fecha) AS INTEGER) as dia_semana,
                COUNT(DISTINCT v.id) as cantidad_ventas,
                COALESCE(SUM(v.total), 0) as ingresos,
                COALESCE((
                    SELECT SUM(vd.subtotal - vd.costo_unitario * vd.cantidad)
                    FROM venta_detalles vd
                    JOIN ventas v2 ON vd.venta_id = v2.id
                    WHERE date(v2.fecha) = date(v.fecha)
                ), 0) as ganancia
            FROM ventas v
            WHERE date(v.fecha) >= ${from}
            GROUP BY date(v.fecha)
            ORDER BY fecha ASC
        `).all();
    },

    getMenosVendidos: (period: string) => {
        const from = getPeriodStart(period);
        return db.prepare(`
            SELECT
                p.nombre,
                p.es_por_kilo,
                COALESCE(SUM(vd.cantidad), 0) as cantidad_total,
                COALESCE(SUM(vd.subtotal), 0) as ingresos_total,
                COALESCE(SUM(vd.subtotal - vd.costo_unitario * vd.cantidad), 0) as ganancia_total
            FROM productos p
            LEFT JOIN venta_detalles vd
                ON (vd.producto_id = p.id OR (vd.producto_id IS NULL AND LOWER(vd.nombre) = LOWER(p.nombre)))
               AND vd.venta_id IN (SELECT id FROM ventas WHERE date(fecha) >= ${from})
            GROUP BY p.id
            ORDER BY cantidad_total ASC, p.nombre ASC
            LIMIT 25
        `).all();
    },

    getStatsMetodoPago: (period: string) => {
        const from = getPeriodStart(period);
        return db.prepare(`
            SELECT metodo_pago, COUNT(*) as cantidad, COALESCE(SUM(monto), 0) as monto_total
            FROM (
                SELECT 'EFECTIVO' as metodo_pago,
                    CASE WHEN monto_efectivo IS NOT NULL THEN monto_efectivo WHEN UPPER(metodo_pago) = 'EFECTIVO' THEN total - COALESCE(monto_fiado, 0) ELSE 0 END as monto
                FROM ventas
                WHERE date(fecha) >= ${from}
                UNION ALL
                SELECT 'OTROS' as metodo_pago,
                    CASE WHEN monto_otros IS NOT NULL THEN monto_otros WHEN UPPER(metodo_pago) = 'OTROS' THEN total - COALESCE(monto_fiado, 0) ELSE 0 END as monto
                FROM ventas
                WHERE date(fecha) >= ${from}
                UNION ALL
                SELECT 'FIADO' as metodo_pago,
                    CASE WHEN UPPER(metodo_pago) = 'FIADO' THEN total ELSE COALESCE(monto_fiado, 0) END as monto
                FROM ventas
                WHERE date(fecha) >= ${from}
            )
            WHERE monto > 0
            GROUP BY metodo_pago
        `).all();
    },

    getStatsCategorias: (period: string) => {
        const from = getPeriodStart(period);
        return db.prepare(`
            SELECT
                COALESCE(c.nombre, c2.nombre, 'Sin categoría') as categoria,
                COALESCE(SUM(vd.subtotal), 0) as ingresos,
                COALESCE(SUM(vd.cantidad), 0) as unidades,
                COALESCE(SUM(vd.subtotal - vd.costo_unitario * vd.cantidad), 0) as ganancia
            FROM venta_detalles vd
            JOIN ventas v ON vd.venta_id = v.id
            LEFT JOIN productos p_id ON p_id.id = vd.producto_id
            LEFT JOIN categorias c ON c.id = p_id.categoria_id
            LEFT JOIN (SELECT LOWER(nombre) as nom, MIN(categoria_id) as cat_id FROM productos GROUP BY LOWER(nombre)) p_nom
                ON vd.producto_id IS NULL AND LOWER(vd.nombre) = p_nom.nom
            LEFT JOIN categorias c2 ON c2.id = p_nom.cat_id
            WHERE date(v.fecha) >= ${from}
            GROUP BY COALESCE(c.id, c2.id, -1), COALESCE(c.nombre, c2.nombre, 'Sin categoría')
            ORDER BY ingresos DESC
        `).all();
    },

    getStatsHoraPico: (period: string) => {
        const from = getPeriodStart(period);
        return db.prepare(`
            SELECT
                CAST(strftime('%H', fecha) AS INTEGER) as hora,
                COUNT(*) as cantidad_ventas,
                COALESCE(SUM(total), 0) as monto_total
            FROM ventas
            WHERE date(fecha) >= ${from}
            GROUP BY hora
            ORDER BY hora
        `).all();
    },

    getProductosBajoStock: (umbral = 5) => {
        return db.prepare(`
            SELECT
                p.nombre,
                p.stock,
                p.precio,
                p.precio_costo,
                p.es_por_kilo,
                COALESCE(c.nombre, 'Varios') as categoria,
                COALESCE((
                    SELECT SUM(vd.cantidad)
                    FROM venta_detalles vd
                    JOIN ventas v ON vd.venta_id = v.id
                    WHERE (vd.producto_id = p.id OR (vd.producto_id IS NULL AND LOWER(vd.nombre) = LOWER(p.nombre)))
                      AND date(v.fecha) >= date('now', '-3 hours', '-30 days')
                ), 0) as vendidos_mes
            FROM productos p
            LEFT JOIN categorias c ON c.id = p.categoria_id
            WHERE p.stock <= ? AND p.stock >= 0
            ORDER BY vendidos_mes DESC, p.stock ASC
            LIMIT 25
        `).all(umbral);
    },
};
