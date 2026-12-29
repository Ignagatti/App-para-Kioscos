import { useState, useEffect } from 'react';
import {
  ShoppingBag,
  Package,
  BarChart3,
  Users,
  ShoppingCart,
  Wallet,
  Moon,
  Sun,
  Settings,
  Truck,
  TrendingUp,
  AlertTriangle,
} from 'lucide-react';
import type { SessionStatus, LicenseStatus, CartItem } from './types/electron';
import { useShortcuts } from './hooks/useShortcuts';

// Components
import Ventas from './components/Ventas';
import Inventario from './components/Inventario';
import Reportes from './components/Reportes';
import Clientes from './components/Clientes';
import Caja from './components/Caja';
import Configuracion from './components/Configuracion';
import Proveedores from './components/Proveedores';
import Estadisticas from './components/Estadisticas';
import LicenseGate from './components/LicenseGate';

function App() {
  const [activeTab, setActiveTab] = useState('venta');
  const [session, setSession] = useState<SessionStatus | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedClient, setSelectedClient] = useState<number | null>(null);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatus | null>(null);
  const [checkingLicense, setCheckingLicense] = useState(false);

  const { shortcuts, setShortcut, resetShortcuts } = useShortcuts();

  useEffect(() => {
    document.body.className = theme;
  }, [theme]);

  useEffect(() => {
    loadSession();
    loadLicense();
    const unsubscribeLicense = window.api.license?.onStatusChange?.((nextStatus) => {
      setLicenseStatus(nextStatus);
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === shortcuts.tabVentas)    setActiveTab('venta');
      if (e.key === shortcuts.tabCaja)      setActiveTab('caja');
      if (e.key === shortcuts.tabInventario) setActiveTab('inventario');
      if (e.key === shortcuts.tabProveedores) setActiveTab('proveedores');
      if (e.key === shortcuts.tabClientes)  setActiveTab('clientes');
      if (e.key === shortcuts.tabReportes)  setActiveTab('reportes');
      if (e.key === shortcuts.tabEstadisticas) setActiveTab('estadisticas');
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      unsubscribeLicense?.();
    };
  }, [shortcuts]);

  const loadSession = async () => {
    try {
      const sessionData = await window.api.db.getSessionStatus();
      setSession(sessionData || null);
    } catch (error) {
      console.error('Error loading session:', error);
    }
  };

  const loadLicense = async () => {
    try {
      if (window.api.license) {
        const st = await window.api.license.getStatus();
        setLicenseStatus(st);
      }
    } catch (error) {
      console.error('Error loading license:', error);
    }
  };

  const handleRefreshLicense = async () => {
    if (!window.api.license) return;
    setCheckingLicense(true);
    try {
      const st = await window.api.license.refresh();
      setLicenseStatus(st);
    } finally {
      setCheckingLicense(false);
    }
  };

  if (licenseStatus && !licenseStatus.allowed) {
    return <LicenseGate status={licenseStatus} onUpdated={setLicenseStatus} />;
  }

  return (
    <div className="app-container">
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="sidebar-header">
          <ShoppingBag color="var(--primary-light)" size={28} />
          <h1>Kiosco Go</h1>
        </div>

        <nav>
          <div className={`nav-item ${activeTab === 'venta' ? 'active' : ''}`} onClick={() => setActiveTab('venta')}>
            <ShoppingCart size={20} />
            <span>Ventas ({shortcuts.tabVentas})</span>
          </div>
          <div className={`nav-item ${activeTab === 'caja' ? 'active' : ''}`} onClick={() => setActiveTab('caja')}>
            <Wallet size={20} />
            <span>Caja ({shortcuts.tabCaja})</span>
          </div>
          <div className={`nav-item ${activeTab === 'inventario' ? 'active' : ''}`} onClick={() => setActiveTab('inventario')}>
            <Package size={20} />
            <span>Inventario ({shortcuts.tabInventario})</span>
          </div>
          <div className={`nav-item ${activeTab === 'proveedores' ? 'active' : ''}`} onClick={() => setActiveTab('proveedores')}>
            <Truck size={20} />
            <span>Proveedores ({shortcuts.tabProveedores})</span>
          </div>
          <div className={`nav-item ${activeTab === 'clientes' ? 'active' : ''}`} onClick={() => setActiveTab('clientes')}>
            <Users size={20} />
            <span>Clientes/Fiados ({shortcuts.tabClientes})</span>
          </div>
          <div className={`nav-item ${activeTab === 'reportes' ? 'active' : ''}`} onClick={() => setActiveTab('reportes')}>
            <BarChart3 size={20} />
            <span>Reportes ({shortcuts.tabReportes})</span>
          </div>
          <div className={`nav-item ${activeTab === 'estadisticas' ? 'active' : ''}`} onClick={() => setActiveTab('estadisticas')}>
            <TrendingUp size={20} />
            <span>Estadísticas ({shortcuts.tabEstadisticas})</span>
          </div>
          <div className={`nav-item ${activeTab === 'configuracion' ? 'active' : ''}`} onClick={() => setActiveTab('configuracion')}>
            <Settings size={20} />
            <span>Configuración</span>
          </div>
        </nav>

        <div style={{ marginTop: 'auto', padding: '0 24px' }}>
            <div style={{
                padding: '12px',
                backgroundColor: session ? 'rgba(53, 138, 95, 0.12)' : 'rgba(196, 77, 77, 0.12)',
                borderRadius: '8px',
                fontSize: '0.8rem',
                color: session ? 'var(--success-light)' : 'var(--danger-light)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                marginBottom: '15px'
            }}>
                <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: session ? 'var(--success)' : 'var(--danger)' }} />
                {session ? 'CAJA ABIERTA' : 'CAJA CERRADA'}
            </div>
            <div className="nav-item" style={{ paddingLeft: 0 }} onClick={() => setTheme(t => t === 'dark' ? 'light' : 'dark')}>
                {theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
                <span>{theme === 'dark' ? 'Modo Claro' : 'Modo Oscuro'}</span>
            </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="main-content">
        {licenseStatus?.expiringSoon && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            padding: '10px 16px',
            marginBottom: '14px',
            borderRadius: '10px',
            backgroundColor: 'rgba(204, 132, 51, 0.14)',
            border: '1px solid rgba(204, 132, 51, 0.45)',
            color: 'var(--warning)',
            fontSize: '0.86rem',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <AlertTriangle size={16} />
              <span>
                Tu abono vence en <strong>{licenseStatus.daysRemaining} {licenseStatus.daysRemaining === 1 ? 'día' : 'días'}</strong> ({licenseStatus.venceEl}). Si ya abonaste, tocá Verificar pago.
              </span>
            </div>
            <button
              onClick={handleRefreshLicense}
              disabled={checkingLicense}
              className="btn"
              style={{
                padding: '5px 12px',
                fontSize: '0.8rem',
                backgroundColor: 'var(--warning)',
                color: '#111',
                fontWeight: 700,
                borderRadius: '6px',
              }}
            >
              {checkingLicense ? 'Verificando...' : 'Verificar pago'}
            </button>
          </div>
        )}

        <header className="header" style={{ marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <h2>
              {activeTab === 'caja' ? 'CAJA' :
               activeTab === 'configuracion' ? 'CONFIGURACIÓN' :
               activeTab === 'estadisticas' ? 'ESTADÍSTICAS' :
               activeTab.toUpperCase()}
            </h2>
          </div>
        </header>

        <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            {activeTab === 'venta'         && <Ventas session={session} quickPayKey={shortcuts.pagarEfectivo} cart={cart} setCart={setCart} selectedClient={selectedClient} setSelectedClient={setSelectedClient} />}
            {activeTab === 'inventario'    && <Inventario />}
            {activeTab === 'caja'          && <Caja session={session} onSessionChange={setSession} />}
            {activeTab === 'clientes'      && <Clientes session={session} />}
            {activeTab === 'proveedores'   && <Proveedores />}
            {activeTab === 'reportes'      && <Reportes />}
            {activeTab === 'estadisticas'  && <Estadisticas />}
            {activeTab === 'configuracion' && (
                <Configuracion
                    shortcuts={shortcuts}
                    onShortcutChange={setShortcut}
                    onReset={resetShortcuts}
                />
            )}
        </div>
      </main>
    </div>
  );
}

export default App;
