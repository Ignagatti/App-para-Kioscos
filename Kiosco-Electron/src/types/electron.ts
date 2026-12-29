export interface Product {
    id: number;
    codigo_barras: string;
    nombre: string;
    precio: number;
    precio_costo: number;
    stock: number;
    categoria_id: number | null;
    es_por_kilo: number;
    precio_por_kilo: number;
    categoria: string;
    proveedores?: string;
}

export interface CartItem extends Product {
    cantidad: number;
    subtotal: number;
    cartId?: number;
}

export interface Category {
    id: number;
    nombre: string;
}

export interface SessionStatus {
    id: number;
    monto_inicial: number;
    fecha_apertura: string;
}

export interface Sale {
    id: number;
    total: number;
    cantidad_items: number;
    metodo_pago: string;
    fecha: string;
    cliente_id: number | null;
    monto_efectivo?: number;
    monto_otros?: number;
    monto_fiado?: number;
}

export interface SaleDetail {
    id?: number;
    venta_id?: number;
    producto_id?: number | null;
    nombre: string;
    precio: number;
    costo_unitario?: number;
    cantidad: number;
    subtotal: number;
}

export interface ReportDetail {
    id: number;
    monto_inicial: number;
    fecha_apertura: string;
    fecha_cierre: string | null;
    estado?: string;
    monto_final_efectivo: number;
    monto_final_otros: number;
    total_ventas: number;
    cantidad_ventas?: number;
    unidades_vendidas?: number;
    ventas_efectivo?: number;
    ventas_otros?: number;
    ventas_fiado?: number;
    entradas_manuales?: number;
    salidas_manuales?: number;
    entradas_efectivo?: number;
    salidas_efectivo?: number;
    costo_total?: number;
    ganancia: number;
    top_producto?: string | null;
}

export interface SessionProductSold {
    nombre: string;
    categoria: string;
    es_por_kilo: number;
    cantidad_total: number;
    precio_unitario: number;
    subtotal_total: number;
    costo_total: number;
    ganancia_total: number;
}

export interface SessionSaleWithDetails extends Sale {
    cliente_nombre?: string | null;
    detalles: SaleDetail[];
}

export interface SessionFullDetail {
    productos: SessionProductSold[];
    ventas: SessionSaleWithDetails[];
    movimientos: Movement[];
}

export interface ReportMonthly {
    periodo: string;
    efectivo: number;
    otros: number;
    total_ventas: number;
    ganancia: number;
}

export interface Client {
    id: number;
    nombre: string;
    saldo: number;
    telefono: string;
}

export interface Supplier {
    id: number;
    nombre: string;
    contacto?: string;
    telefono?: string;
    email?: string;
    direccion?: string;
    notas?: string;
    fecha_creacion?: string;
}

export interface Movement {
    id: number;
    fecha: string;
    tipo: string;
    categoria: string;
    monto: number;
    descripcion: string;
    metodo_pago: string;
    sesion_id: number;
}

export interface StatsResumen {
    total_ventas: number;
    ingresos: number;
    ganancia: number;
    ticket_promedio: number;
    ticket_maximo?: number;
    items_promedio?: number;
    unidades_totales?: number;
    costo_mercaderia?: number;
    items_sin_costo?: number;
    gastos_salidas?: number;
    ingresos_extra?: number;
    dias_activos?: number;
    deuda_clientes_total?: number;
    valor_inventario_venta?: number;
    valor_inventario_costo?: number;
}

export interface TopProducto {
    nombre: string;
    cantidad_total: number;
    ingresos_total: number;
    costo_total?: number;
    ganancia_total: number;
    tickets_count?: number;
    es_por_kilo: number;
    stock_actual?: number;
}

export interface StatsPorDia {
    fecha: string;
    dia_semana: number;
    cantidad_ventas: number;
    ingresos: number;
    ganancia: number;
}

export interface StatsMetodoPago {
    metodo_pago: string;
    cantidad: number;
    monto_total: number;
}

export interface StatsCategoria {
    categoria: string;
    ingresos: number;
    unidades: number;
    ganancia: number;
}

export interface StatsHoraPico {
    hora: number;
    cantidad_ventas: number;
    monto_total: number;
}

export interface ProductoBajoStock {
    nombre: string;
    stock: number;
    precio: number;
    precio_costo?: number;
    categoria: string;
    es_por_kilo: number;
    vendidos_mes?: number;
}

export interface LicenseStatus {
    status: 'VALID' | 'UNACTIVATED' | 'EXPIRED' | 'SUSPENDED' | 'HWID_MISMATCH' | 'CLOCK_TAMPERED' | 'INVALID_SIGNATURE';
    allowed: boolean;
    mode: 'production' | 'dev';
    hwid: string;
    hostname?: string;
    kiosco?: string;
    venceEl?: string;
    daysRemaining?: number;
    expiringSoon?: boolean;
    message?: string;
}

export interface ElectronAPI {
    db: {
        getProducts: () => Promise<Product[]>;
        getProductByBarcode: (barcode: string) => Promise<Product | undefined>;
        searchProducts: (query: string) => Promise<Product[]>;
        saveProduct: (data: any) => Promise<{ id: number, updated: boolean }>;
        deleteProduct: (id: number) => Promise<void>;
        
        getCategories: () => Promise<Category[]>;
        addCategory: (nombre: string) => Promise<number>;
        
        getLastClosingAmount: () => Promise<number | null>;
        getSessionStatus: () => Promise<SessionStatus | undefined>;
        openCaja: (monto: number) => Promise<{ id: number }>;
        closeCaja: (data: { sessionId: number, montoEfectivo: number, montoOtros: number }) => Promise<void>;
        getCajaActual: (sessionId: number) => Promise<{ efectivo: number, otros: number }>;
        getTotalesSugeridos: (sessionId: number) => Promise<{ efectivo: number, otros: number }>;
        getSalesForSession: (sessionId: number) => Promise<Sale[]>;
        getSaleDetails: (ventaId: number) => Promise<SaleDetail[]>;
        createSale: (data: any) => Promise<{ ventaId: number }>;
        
        getReportDetail: () => Promise<ReportDetail[]>;
        getSessionFullDetail: (sessionId: number) => Promise<SessionFullDetail>;
        getReportMonthly: () => Promise<ReportMonthly[]>;
        clearHistory: () => Promise<void>;
        
        getClients: () => Promise<Client[]>;
        addClient: (data: { nombre: string, telefono: string, saldo?: number }) => Promise<{ id: number }>;
        payClientDebt: (data: { clientId: number, amount: number, metodoPago: 'EFECTIVO' | 'OTROS' }) => Promise<void>;
        addClientDebt: (data: { clientId: number, amount: number }) => Promise<void>;
        getClientSales: (clientId: number) => Promise<Sale[]>;
        deleteClient: (id: number) => Promise<void>;
        
        addMovimiento: (data: { tipo: string, categoria: string, monto: number, descripcion: string, sesionId: number, metodoPago: string }) => Promise<void>;
        getMovimientos: (sessionId: number) => Promise<Movement[]>;
        
        getSuppliers: () => Promise<Supplier[]>;
        saveSupplier: (data: Partial<Supplier>) => Promise<{ id: number, updated: boolean }>;
        deleteSupplier: (id: number) => Promise<void>;
        getSuppliersByProduct: (productId: number) => Promise<Supplier[]>;
        getProductsBySupplier: (supplierId: number) => Promise<Product[]>;
        updateProductSuppliers: (data: { productId: number, supplierIds: number[] }) => Promise<void>;

        getStatsResumen: (period: string) => Promise<StatsResumen>;
        getTopProductos: (period: string) => Promise<TopProducto[]>;
        getStatsPorDia: (period: string) => Promise<StatsPorDia[]>;
        getMenosVendidos: (period: string) => Promise<TopProducto[]>;
        getStatsMetodoPago: (period: string) => Promise<StatsMetodoPago[]>;
        getStatsCategorias: (period: string) => Promise<StatsCategoria[]>;
        getStatsHoraPico: (period: string) => Promise<StatsHoraPico[]>;
        getProductosBajoStock: (umbral?: number) => Promise<ProductoBajoStock[]>;
    };
    barcode: {
        lookup: (barcode: string) => Promise<{ found: boolean, name?: string }>;
    };
    license?: {
        getStatus: () => Promise<LicenseStatus>;
        getHwid: () => Promise<string>;
        activate: (codigo: string) => Promise<{ ok: boolean; status: LicenseStatus; error?: string }>;
        refresh: () => Promise<LicenseStatus>;
        importOffline?: () => Promise<{ ok: boolean; canceled?: boolean; status: LicenseStatus; error?: string }>;
        onStatusChange?: (cb: (status: LicenseStatus) => void) => () => void;
    };
    pdf?: {
        exportSession: (data: { session: ReportDetail; fullDetail: SessionFullDetail }) => Promise<{ ok: boolean; canceled?: boolean; filePath?: string; error?: string }>;
        exportStats: (data: {
            periodLabel: string;
            resumen: StatsResumen | null;
            topProductos: TopProducto[];
            categorias: StatsCategoria[];
            metodoPago: StatsMetodoPago[];
            bajoStock: ProductoBajoStock[];
        }) => Promise<{ ok: boolean; canceled?: boolean; filePath?: string; error?: string }>;
    };
    backup?: {
        getInfo: () => Promise<{ folder: string; lastBackup: string | null; count: number }>;
        exportBackup: () => Promise<{ canceled: boolean; filePath?: string; size?: number }>;
        openFolder: () => Promise<{ success: boolean }>;
    };
}

declare global {
    interface Window {
        api: ElectronAPI;
    }
}
