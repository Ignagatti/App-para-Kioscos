import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import path from 'path';
import { dbService, initDb, db, createAutoDailyBackup, exportDatabaseBackup, getBackupDir, getBackupInfo } from './db';
import { evaluateLocalLicense, activateLicense, refreshLicenseFromServer, getMachineHwid, importOfflineLicenseFile } from './license';
import { exportSessionReportPdf, exportStatsReportPdf } from './pdfReport';
import https from 'https';

let mainWindow: BrowserWindow | null = null;

function createWindow() {
    const iconPath = path.join(__dirname, '../assets/logokiosco.ico');
    const win = new BrowserWindow({
        width: 1280,
        height: 850,
        minWidth: 900,
        minHeight: 600,
        show: false,
        title: "Kiosco Go",
        icon: iconPath,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            devTools: !app.isPackaged,
        },
    });
    mainWindow = win;
    win.once('ready-to-show', () => {
        win.maximize();
        win.show();
    });
    win.on('closed', () => {
        if (mainWindow === win) mainWindow = null;
    });

    if (app.isPackaged) {
        win.webContents.on('before-input-event', (event, input) => {
            const key = input.key.toUpperCase();
            if (
                key === 'F12' ||
                (input.control && input.shift && (key === 'I' || key === 'J' || key === 'C')) ||
                (input.control && key === 'U')
            ) {
                event.preventDefault();
            }
        });
    }

    win.setMenuBarVisibility(false);

    const isDev = !app.isPackaged;
    if (isDev) {
        win.loadURL('http://localhost:5173');
    } else {
        win.loadFile(path.join(__dirname, '../dist/index.html'));
    }
}

// ── API Externa: Open Food Facts ──
function fetchProductFromAPI(barcode: string): Promise<{ found: boolean; name?: string }> {
    return new Promise((resolve) => {
        const url = `https://world.openfoodfacts.org/api/v0/product/${barcode}.json`;
        const timer = setTimeout(() => resolve({ found: false }), 3_000);
        https.get(url, (res) => {
            let data = '';
            res.on('data', (chunk) => data += chunk);
            res.on('end', () => {
                clearTimeout(timer);
                try {
                    const json = JSON.parse(data);
                    if (json.status === 1 && json.product) {
                        const name = json.product.product_name || json.product.product_name_es || json.product.product_name_en || '';
                        resolve({ found: true, name });
                    } else {
                        resolve({ found: false });
                    }
                } catch {
                    resolve({ found: false });
                }
            });
        }).on('error', () => {
            clearTimeout(timer);
            resolve({ found: false });
        });
    });
}

app.whenReady().then(() => {
    console.log("Iniciando Aplicación...");
    if (process.platform === 'win32') {
        app.setAppUserModelId('com.kioscopro.app');
    }
    
    initDb();
    createAutoDailyBackup().catch(() => {});
    
    // Loguear tablas existentes para depuración
    try {
        const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
        console.log("Tablas encontradas:", tables.map((t: any) => t.name).join(', '));
    } catch (e) {
        console.error("Error al listar tablas:", e);
    }

    createWindow();

    const syncAndNotifyLicense = async () => {
        try {
            const status = await refreshLicenseFromServer(true);
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('license:updated', status);
            }
        } catch {
            /* offline: mantiene estado local */
        }
    };

    // Verifica contra el servidor al abrir la app (cuando termina de cargar la ventana) y cada 2 horas
    mainWindow?.webContents.once('did-finish-load', () => {
        syncAndNotifyLicense();
    });
    setInterval(() => {
        syncAndNotifyLicense();
    }, 2 * 60 * 60 * 1000);

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});

// ══════════════════════════════════════
//  IPC HANDLERS
// ══════════════════════════════════════

// ── Productos ──
ipcMain.handle('db:getProducts', () => dbService.getProducts());
ipcMain.handle('db:getProductByBarcode', (_, barcode) => dbService.getProductByBarcode(barcode));
ipcMain.handle('db:searchProducts', (_, query) => dbService.searchProducts(query));
ipcMain.handle('db:saveProduct', (_, data) => dbService.saveProduct(data));
ipcMain.handle('db:deleteProduct', (_, id) => dbService.deleteProduct(id));

// ── API Externa ──
ipcMain.handle('api:lookupBarcode', async (_, barcode) => {
    return await fetchProductFromAPI(barcode);
});

// ── Categorías ──
ipcMain.handle('db:getCategories', () => dbService.getCategories());
ipcMain.handle('db:addCategory', (_, nombre) => dbService.addCategory(nombre));

// ── Caja ──
ipcMain.handle('db:getSessionStatus', () => dbService.getSessionStatus());
ipcMain.handle('db:openCaja', (_, monto) => dbService.openCaja(monto));
ipcMain.handle('db:closeCaja', (_, data) => dbService.closeCaja(data.sessionId, data.montoEfectivo, data.montoOtros));
ipcMain.handle('db:getCajaActual', (_, sessionId) => dbService.getCajaActual(sessionId));
ipcMain.handle('db:getTotalesSugeridos', (_, sessionId) => dbService.getTotalesSugeridos(sessionId));
ipcMain.handle('db:getSalesForSession', (_, sessionId) => dbService.getSalesForSession(sessionId));
ipcMain.handle('db:getSaleDetails', (_, ventaId) => dbService.getSaleDetails(ventaId));

// ── Ventas ──
ipcMain.handle('db:createSale', (_, data) => {
    return dbService.createSale(
        data.total,
        data.items.length,
        data.paymentMethod,
        data.sessionId,
        data.clientId,
        data.items,
        data.montoFiado || 0,
        data.pagos
    );
});

// ── Reportes ──
ipcMain.handle('db:getReportDetail', () => dbService.getReportDetail());
ipcMain.handle('db:getSessionFullDetail', (_, sessionId) => dbService.getSessionFullDetail(sessionId));
ipcMain.handle('db:getReportMonthly', () => dbService.getReportMonthly());
ipcMain.handle('db:clearHistory', () => dbService.clearHistory());

// ── Clientes ──
ipcMain.handle('db:getLastClosingAmount', () => dbService.getLastClosingAmount());
ipcMain.handle('db:getClients', () => dbService.getClients());
ipcMain.handle('db:addClient', (_, data) => dbService.addClient(data.nombre, data.telefono, data.saldo || 0));
ipcMain.handle('db:payClientDebt', (_, data) => dbService.payClientDebt(data.clientId, data.amount, data.metodoPago));
ipcMain.handle('db:addClientDebt', (_, data) => dbService.addClientDebt(data.clientId, data.amount));
ipcMain.handle('db:getClientSales', (_, clientId) => dbService.getClientSales(clientId));
ipcMain.handle('db:deleteClient', (_, id) => dbService.deleteClient(id));

// ── Movimientos ──
ipcMain.handle('db:addMovimiento', (_, data) => dbService.addMovimiento(data.tipo, data.categoria, data.monto, data.descripcion, data.sesionId, data.metodoPago));
ipcMain.handle('db:getMovimientos', (_, sessionId) => dbService.getMovimientos(sessionId));

// ── Proveedores ──
ipcMain.handle('db:getSuppliers', () => dbService.getSuppliers());
ipcMain.handle('db:saveSupplier', (_, data) => dbService.saveSupplier(data));
ipcMain.handle('db:deleteSupplier', (_, id) => dbService.deleteSupplier(id));
ipcMain.handle('db:getSuppliersByProduct', (_, productId) => dbService.getSuppliersByProduct(productId));
ipcMain.handle('db:getProductsBySupplier', (_, supplierId) => dbService.getProductsBySupplier(supplierId));
ipcMain.handle('db:updateProductSuppliers', (_, data) => dbService.updateProductSuppliers(data.productId, data.supplierIds));

// ── Estadísticas ──
ipcMain.handle('db:getStatsResumen', (_, period) => dbService.getStatsResumen(period));
ipcMain.handle('db:getTopProductos', (_, period) => dbService.getTopProductos(period));
ipcMain.handle('db:getStatsPorDia', (_, period) => dbService.getStatsPorDia(period));
ipcMain.handle('db:getMenosVendidos', (_, period) => dbService.getMenosVendidos(period));
ipcMain.handle('db:getStatsMetodoPago', (_, period) => dbService.getStatsMetodoPago(period));
ipcMain.handle('db:getStatsCategorias', (_, period) => dbService.getStatsCategorias(period));
ipcMain.handle('db:getStatsHoraPico', (_, period) => dbService.getStatsHoraPico(period));
ipcMain.handle('db:getProductosBajoStock', (_, umbral) => dbService.getProductosBajoStock(umbral));

// ── Licencias ──
ipcMain.handle('license:getStatus', () => evaluateLocalLicense());
ipcMain.handle('license:getHwid', () => getMachineHwid());
ipcMain.handle('license:activate', (_, codigo: string) => activateLicense(codigo));
ipcMain.handle('license:refresh', () => refreshLicenseFromServer(true));
ipcMain.handle('license:importOffline', () => importOfflineLicenseFile());

// ── Exportación PDF Formal A4 ──
ipcMain.handle('pdf:exportSession', (_, data) => exportSessionReportPdf(data.session, data.fullDetail));
ipcMain.handle('pdf:exportStats', (_, data) => exportStatsReportPdf(data));

// ── Copias de Seguridad (Backup SQLite) ──
ipcMain.handle('backup:getInfo', () => getBackupInfo());
ipcMain.handle('backup:openFolder', async () => {
    await shell.openPath(getBackupDir());
    return { success: true };
});
ipcMain.handle('backup:export', async () => {
    const nowAR = new Date(Date.now() - 3 * 60 * 60 * 1000);
    const defaultName = `KioscoGo_Respaldo_${nowAR.toISOString().slice(0, 10)}.db`;
    const { canceled, filePath } = await dialog.showSaveDialog({
        title: 'Guardar copia de seguridad de Kiosco Go',
        defaultPath: path.join(app.getPath('documents'), defaultName),
        filters: [{ name: 'Base de datos SQLite (*.db)', extensions: ['db'] }],
    });
    if (canceled || !filePath) return { canceled: true };
    const result = await exportDatabaseBackup(filePath);
    return { canceled: false, ...result };
});
