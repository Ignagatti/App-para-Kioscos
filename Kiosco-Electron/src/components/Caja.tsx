import React, { useState, useEffect } from 'react';
import { Lock, Unlock, DollarSign } from 'lucide-react';
import Swal from 'sweetalert2';
import withReactContent from 'sweetalert2-react-content';
import type { SessionStatus, Movement } from '../types/electron';
import { blockInvalidNumberKeys, sanitizePositiveNumber } from '../utils/numberInput';

const MySwal = withReactContent(Swal);

interface CajaProps {
    session: SessionStatus | null;
    onSessionChange: (session: SessionStatus | null) => void;
}

const TZ_AR = 'America/Argentina/Buenos_Aires';

// fecha_apertura se guarda como 'YYYY-MM-DD HH:MM:SS' ya en hora Argentina;
// si viene en otro formato (ISO/UTC) se convierte a la fecha Argentina.
function diaArgentina(fecha: string): string {
    if (/^\d{4}-\d{2}-\d{2} /.test(fecha)) return fecha.slice(0, 10);
    return new Date(fecha).toLocaleDateString('en-CA', { timeZone: TZ_AR });
}

export default function Caja({ session, onSessionChange }: CajaProps) {
    const [montoInicial, setMontoInicial] = useState('');
    const hoyAR = new Date().toLocaleDateString('en-CA', { timeZone: TZ_AR });
    const cajaVieja = !!session && diaArgentina(session.fecha_apertura) < hoyAR;

    // Close Session State
    const [montoEfectivo, setMontoEfectivo] = useState('');
    const [montoOtros, setMontoOtros] = useState('');
    
    // Movement State
    const [isMovementModalOpen, setIsMovementModalOpen] = useState(false);
    const [movTipo, setMovTipo] = useState('ENTRADA');
    const [movCategoria, setMovCategoria] = useState('');
    const [movMonto, setMovMonto] = useState<number | ''>('');
    const [movDesc, setMovDesc] = useState('');
    const [movMetodo, setMovMetodo] = useState('EFECTIVO');
    
    const [movimientos, setMovimientos] = useState<Movement[]>([]);
    const [cajaTotal, setCajaTotal] = useState({ efectivo: 0, otros: 0 });

    useEffect(() => {
        if (!session) {
            window.api.db.getLastClosingAmount().then(amount => {
                if (amount !== null && amount !== undefined) {
                    setMontoInicial(String(amount));
                }
            }).catch(() => {});
        }
    }, [session]);

    useEffect(() => {
        if (session) {
            loadMovimientos(session.id);
            loadCajaTotal(session.id);
        }
        const handleEsc = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setIsMovementModalOpen(false);
        };
        window.addEventListener('keydown', handleEsc);
        
        // Polling to update caja total and movements every 5 seconds
        const interval = setInterval(() => {
            if (session) {
                loadCajaTotal(session.id);
                loadMovimientos(session.id);
            }
        }, 5000);
        
        return () => {
            window.removeEventListener('keydown', handleEsc);
            clearInterval(interval);
        };
    }, [session]);

    const loadMovimientos = async (sessionId: number) => {
        try {
            const data = await window.api.db.getMovimientos(sessionId);
            setMovimientos(data);
        } catch (e) {
            console.error(e);
        }
    };

    const loadCajaTotal = async (sessionId: number) => {
        try {
            const data = await window.api.db.getCajaActual(sessionId);
            setCajaTotal(data);
        } catch (e) {
            console.error(e);
        }
    };

    const handleOpen = async (e: React.FormEvent) => {
        e.preventDefault();
        const rawStr = montoInicial.toString().trim().replace(/\$/g, '').replace(',', '.');
        const mi = parseFloat(rawStr);
        if (!montoInicial.trim() || isNaN(mi) || mi < 0) {
            MySwal.fire('Atención', 'Ingresa un monto inicial válido.', 'warning');
            return;
        }
        try {
            const res = await window.api.db.openCaja(mi);
            let newSession = await window.api.db.getSessionStatus();
            if (!newSession && res?.id) {
                newSession = {
                    id: res.id,
                    monto_inicial: mi,
                    fecha_apertura: new Date().toISOString()
                };
            }
            onSessionChange(newSession || null);
            setMontoInicial('');
            MySwal.fire({
                icon: 'success',
                title: 'Caja abierta',
                text: `Turno iniciado con $${mi.toLocaleString()}`,
                timer: 1500,
                showConfirmButton: false,
                background: 'var(--bg-card)',
                color: 'var(--text-primary)'
            });
        } catch (error) {
            console.error("Error abriendo caja:", error);
            MySwal.fire('Error', 'Error al abrir caja.', 'error');
        }
    };

    const handleClose = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!session) return;
        const ef = parseFloat(montoEfectivo.trim().replace(',', '.'));
        const ot = parseFloat(montoOtros.trim().replace(',', '.'));
        if (!montoEfectivo.trim() || isNaN(ef) || ef < 0 || !montoOtros.trim() || isNaN(ot) || ot < 0) {
            MySwal.fire('Atención', 'Ingresa montos finales válidos (no negativos).', 'warning');
            return;
        }

        const result = await MySwal.fire({
            title: '¿Cerrar caja?',
            text: "Estás por cerrar el turno actual.",
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: '#c44d4d',
            cancelButtonColor: '#3a3f3c',
            confirmButtonText: 'Sí, cerrar',
            cancelButtonText: 'Cancelar',
            background: 'var(--bg-card)',
            color: 'var(--text-primary)'
        });

        if (result.isConfirmed) {
            try {
                await window.api.db.closeCaja({
                    sessionId: session.id,
                    montoEfectivo: ef || 0,
                    montoOtros: ot || 0
                });
                onSessionChange(null);
                setMontoEfectivo('');
                setMontoOtros('');
                MySwal.fire({
                    icon: 'success',
                    title: 'Caja cerrada con éxito.',
                    timer: 1500,
                    showConfirmButton: false,
                    background: 'var(--bg-card)',
                    color: 'var(--text-primary)'
                });
            } catch (error) {
                console.error("Error cerrando caja:", error);
                MySwal.fire('Error', 'Error al cerrar caja.', 'error');
            }
        }
    };

    const handleAddMovement = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!session) return;
        const montoNum = Number(movMonto);
        if (movMonto === '' || !Number.isFinite(montoNum) || montoNum <= 0 || !movCategoria) {
            MySwal.fire('Faltan datos', 'Completa los campos obligatorios.', 'warning');
            return;
        }
        if (movTipo === 'SALIDA') {
            const disponible = movMetodo === 'OTROS' ? cajaTotal.otros : cajaTotal.efectivo;
            if (montoNum > disponible + 0.001) {
                const label = movMetodo === 'OTROS' ? 'otros medios' : 'efectivo';
                MySwal.fire({
                    icon: 'warning',
                    title: 'Saldo insuficiente',
                    text: `No podés retirar $${montoNum.toLocaleString()} en ${label} porque solo hay $${Math.max(0, disponible).toLocaleString()} disponibles.`,
                    background: 'var(--bg-card)',
                    color: 'var(--text-primary)'
                });
                return;
            }
        }

        try {
            await window.api.db.addMovimiento({
                tipo: movTipo,
                categoria: movCategoria,
                monto: montoNum,
                descripcion: movDesc,
                sesionId: session.id,
                metodoPago: movMetodo
            });
            setIsMovementModalOpen(false);
            setMovCategoria('');
            setMovMonto('');
            setMovDesc('');
            loadMovimientos(session.id);
            loadCajaTotal(session.id);
            MySwal.fire({
                icon: 'success',
                title: 'Movimiento registrado',
                timer: 1500,
                showConfirmButton: false,
                background: 'var(--bg-card)',
                color: 'var(--text-primary)'
            });
        } catch (error: any) {
            console.error("Error adding movement:", error);
            const msg = typeof error?.message === 'string'
                ? error.message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '')
                : 'Error al registrar movimiento.';
            MySwal.fire({
                icon: 'error',
                title: 'No se pudo registrar',
                text: msg,
                background: 'var(--bg-card)',
                color: 'var(--text-primary)'
            });
        }
    };

    return (
        <div style={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="caja-layout">
                {/* Panel Izquierdo: Estado y Acciones de Caja */}
                <div style={{ flex: 1, minWidth: 0, minHeight: 0, overflowY: 'auto', backgroundColor: 'var(--bg-card)', padding: '20px 22px', borderRadius: '16px', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column' }}>
                    <h3 style={{ marginTop: 0, marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '10px', fontSize: '1.1rem' }}>
                        {session ? <Unlock color="var(--success-light)" size={20} /> : <Lock color="var(--danger-light)" size={20} />}
                        Estado de Caja
                    </h3>
                    
                    {!session ? (
                        <form onSubmit={handleOpen} style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                            <div style={{ padding: '20px', backgroundColor: 'rgba(196, 77, 77, 0.12)', borderRadius: '8px', color: 'var(--danger-light)', textAlign: 'center', marginBottom: '10px' }}>
                                La caja está cerrada. Debes abrirla para comenzar a operar.
                            </div>
                            <div>
                                <label style={{ display: 'block', marginBottom: '5px', color: 'var(--text-secondary)' }}>Monto Inicial ($)</label>
                                <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    required
                                    value={montoInicial}
                                    onKeyDown={blockInvalidNumberKeys}
                                    onChange={e => setMontoInicial(sanitizePositiveNumber(e.target.value))}
                                    style={{ width: '100%', padding: '15px', backgroundColor: 'var(--bg-main)', border: '1px solid var(--border)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '1.1rem', boxSizing: 'border-box' }}
                                />
                            </div>
                            <button type="submit" className="btn btn-primary" style={{ backgroundColor: 'var(--primary)', padding: '15px', fontSize: '1.1rem', marginTop: '10px' }}>
                                Abrir Caja
                            </button>
                        </form>
                    ) : (
                        <form onSubmit={handleClose} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            {cajaVieja && (
                                <div role="alert" style={{ padding: '11px 14px', backgroundColor: 'rgba(196, 77, 77, 0.12)', border: '1px solid var(--danger-light)', borderRadius: '8px', color: 'var(--danger-light)' }}>
                                    <strong>Quedó una caja sin cerrar</strong><br/>
                                    <span style={{ fontSize: '0.82rem' }}>Esta caja se abrió el día anterior o antes. Hacé el cierre primero para poder abrir una nueva.</span>
                                </div>
                            )}

                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                                <div style={{ padding: '12px', backgroundColor: 'var(--bg-main)', border: '1.5px solid var(--success)', borderRadius: '12px', textAlign: 'center' }}>
                                    <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '1px', fontWeight: 600 }}>Efectivo</span>
                                    <div style={{ fontSize: 'clamp(1.25rem, 2vw, 1.7rem)', fontWeight: 700, color: 'var(--success-light)', margin: '4px 0' }}>
                                        ${cajaTotal.efectivo.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </div>
                                </div>
                                <div style={{ padding: '12px', backgroundColor: 'var(--bg-main)', border: '1.5px solid var(--accent)', borderRadius: '12px', textAlign: 'center' }}>
                                    <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '1px', fontWeight: 600 }}>Otros (QR/Tarj)</span>
                                    <div style={{ fontSize: 'clamp(1.25rem, 2vw, 1.7rem)', fontWeight: 700, color: 'var(--accent)', margin: '4px 0' }}>
                                        ${cajaTotal.otros.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </div>
                                </div>
                            </div>

                            <div style={{ padding: '11px 14px', backgroundColor: 'rgba(53, 138, 95, 0.12)', borderRadius: '8px', color: 'var(--success-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <div>
                                    <strong>Caja Abierta</strong><br/>
                                    <span style={{ fontSize: '0.8rem' }}>Desde: {new Date(session.fecha_apertura).toLocaleString()}</span>
                                </div>
                                <div style={{ textAlign: 'right' }}>
                                    <span style={{ fontSize: '0.8rem' }}>Monto Inicial</span><br/>
                                    <strong>${session.monto_inicial.toLocaleString()}</strong>
                                </div>
                            </div>
                            
                            <div>
                                <div style={{ marginBottom: '10px' }}>
                                    <label style={{ display: 'block', marginBottom: '4px', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>Efectivo en Caja al cierre ($)</label>
                                    <input 
                                        type="number" 
                                        step="0.01" 
                                        min="0"
                                        required 
                                        value={montoEfectivo} 
                                        onKeyDown={blockInvalidNumberKeys}
                                        onChange={e => setMontoEfectivo(sanitizePositiveNumber(e.target.value))}
                                        style={{ width: '100%', padding: '11px 12px', backgroundColor: 'var(--bg-main)', border: '1px solid var(--border)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '1.05rem', boxSizing: 'border-box' }}
                                    />
                                </div>
                                <div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                                        <label style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>Total cobrado por otros medios ($)</label>
                                        <button 
                                            type="button"
                                            onClick={async () => {
                                                if (session) {
                                                    const sug = await window.api.db.getTotalesSugeridos(session.id);
                                                    setMontoEfectivo(Math.round(sug.efectivo).toString());
                                                    setMontoOtros(Math.round(sug.otros).toString());
                                                }
                                            }}
                                            style={{ fontSize: '0.75rem', backgroundColor: 'rgba(45, 122, 95, 0.12)', color: 'var(--primary-light)', border: '1px solid var(--primary)', padding: '2px 8px', borderRadius: '4px', cursor: 'pointer' }}
                                        >
                                            Sugerir montos
                                        </button>
                                    </div>
                                    <input 
                                        type="number" 
                                        step="0.01" 
                                        min="0"
                                        required 
                                        value={montoOtros} 
                                        onKeyDown={blockInvalidNumberKeys}
                                        onChange={e => setMontoOtros(sanitizePositiveNumber(e.target.value))}
                                        style={{ width: '100%', padding: '11px 12px', backgroundColor: 'var(--bg-main)', border: '1px solid var(--border)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '1.05rem', boxSizing: 'border-box' }}
                                    />
                                </div>
                            </div>
                            <button type="submit" className="btn btn-primary" style={{ backgroundColor: 'var(--danger)', padding: '13px', fontSize: '1.05rem', marginTop: '2px' }}>
                                Cerrar Caja
                            </button>
                        </form>
                    )}
                </div>

                {/* Panel Derecho: Movimientos */}
                <div style={{ flex: 1, minWidth: 0, minHeight: 0, backgroundColor: 'var(--bg-card)', padding: '20px 22px', borderRadius: '16px', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                        <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <DollarSign color="var(--primary-light)" />
                            Movimientos de Dinero
                        </h3>
                        <button 
                            className="btn btn-primary" 
                            onClick={() => setIsMovementModalOpen(true)}
                            disabled={!session}
                            style={{ padding: '8px 15px' }}
                        >
                            Nuevo
                        </button>
                    </div>
                    
                    <div className="data-table-container" style={{ flex: 1, overflowY: 'auto' }}>
                        <table style={{ width: '100%' }}>
                            <thead>
                                <tr>
                                    <th>Hora</th>
                                    <th>Tipo</th>
                                    <th>Método</th>
                                    <th>Categoría</th>
                                    <th>Descripción</th>
                                    <th style={{ textAlign: 'right' }}>Monto</th>
                                </tr>
                            </thead>
                            <tbody>
                                {!session ? (
                                    <tr><td colSpan={6} style={{ textAlign: 'center', padding: '40px' }}>Abre la caja para ver y registrar movimientos.</td></tr>
                                ) : movimientos.length === 0 ? (
                                    <tr><td colSpan={6} style={{ textAlign: 'center', padding: '40px' }}>No hay movimientos en esta sesión.</td></tr>
                                ) : movimientos.map((mov, idx) => (
                                    <tr key={idx}>
                                        <td style={{ color: 'var(--text-secondary)' }}>{new Date(mov.fecha).toLocaleTimeString()}</td>
                                        <td>
                                            <span style={{ 
                                                padding: '4px 10px', 
                                                borderRadius: '20px', 
                                                fontSize: '0.75rem', 
                                                fontWeight: 700,
                                                backgroundColor: mov.tipo === 'ENTRADA' ? 'rgba(53, 138, 95, 0.14)' : 
                                                                mov.tipo === 'VENTA' ? 'rgba(196, 132, 61, 0.14)' : 'rgba(196, 77, 77, 0.14)',
                                                color: mov.tipo === 'ENTRADA' ? 'var(--success-light)' : 
                                                       mov.tipo === 'VENTA' ? 'var(--accent)' : 'var(--danger-light)'
                                            }}>
                                                {mov.tipo}
                                            </span>
                                        </td>
                                        <td>
                                            <span style={{ fontSize: '0.75rem', opacity: 0.7 }}>{mov.metodo_pago}</span>
                                        </td>
                                        <td>{mov.categoria}</td>
                                        <td>{mov.descripcion}</td>
                                        <td style={{ textAlign: 'right', fontWeight: 700, color: mov.tipo === 'SALIDA' ? 'var(--danger-light)' : 'var(--success-light)' }}>
                                            {mov.tipo === 'SALIDA' ? '-' : '+'}${mov.monto.toLocaleString()}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            {/* Modal de Movimiento */}
            {isMovementModalOpen && session && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
                    <div style={{ backgroundColor: 'var(--bg-card)', padding: '30px', borderRadius: '16px', width: '450px', border: '1px solid var(--border)', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)' }}>
                        <h3 style={{ marginTop: 0, marginBottom: '20px', fontSize: '1.5rem', fontWeight: 600 }}>Registrar Movimiento</h3>
                        <form onSubmit={handleAddMovement} style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                            <div>
                                <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>Tipo de Movimiento</label>
                                <select 
                                    value={movTipo} 
                                    onChange={e => setMovTipo(e.target.value)}
                                    style={{ width: '100%', padding: '10px', backgroundColor: 'var(--bg-main)', border: '1px solid var(--border)', borderRadius: '8px', color: 'var(--text-primary)' }}
                                >
                                    <option value="ENTRADA">Entrada de Dinero (Suma a caja)</option>
                                    <option value="SALIDA">Salida de Dinero (Resta a caja)</option>
                                </select>
                            </div>
                            <div>
                                <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>Medio de Pago</label>
                                <select 
                                    value={movMetodo} 
                                    onChange={e => setMovMetodo(e.target.value)}
                                    style={{ width: '100%', padding: '10px', backgroundColor: 'var(--bg-main)', border: '1px solid var(--border)', borderRadius: '8px', color: 'var(--text-primary)' }}
                                >
                                    <option value="EFECTIVO">Efectivo</option>
                                    <option value="OTROS">Otros (QR/Tarjeta)</option>
                                </select>
                            </div>
                            <div>
                                <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>Categoría *</label>
                                <input 
                                    type="text" 
                                    required 
                                    placeholder="Ej: Pago a proveedor, Retiro dueño..."
                                    value={movCategoria} 
                                    onChange={e => setMovCategoria(e.target.value)} 
                                    style={{ width: '100%', padding: '10px', backgroundColor: 'var(--bg-main)', border: '1px solid var(--border)', borderRadius: '8px', color: 'var(--text-primary)', boxSizing: 'border-box' }} 
                                />
                            </div>
                            <div>
                                <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>Monto ($) *</label>
                                <input 
                                    type="number" 
                                    step="0.01" 
                                    min="0.01"
                                    required 
                                    value={movMonto} 
                                    onKeyDown={blockInvalidNumberKeys}
                                    onChange={e => {
                                        const clean = sanitizePositiveNumber(e.target.value);
                                        setMovMonto(clean ? Number(clean) : '');
                                    }} 
                                    style={{ width: '100%', padding: '10px', backgroundColor: 'var(--bg-main)', border: '1px solid var(--border)', borderRadius: '8px', color: 'var(--text-primary)', boxSizing: 'border-box' }} 
                                />
                            </div>
                            <div>
                                <label style={{ display: 'block', marginBottom: '5px', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>Descripción (Opcional)</label>
                                <textarea 
                                    rows={3}
                                    value={movDesc} 
                                    onChange={e => setMovDesc(e.target.value)} 
                                    style={{ width: '100%', padding: '10px', backgroundColor: 'var(--bg-main)', border: '1px solid var(--border)', borderRadius: '8px', color: 'var(--text-primary)', boxSizing: 'border-box', resize: 'none' }} 
                                />
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
                                <button type="button" className="btn" onClick={() => setIsMovementModalOpen(false)} style={{ backgroundColor: 'transparent', border: '1px solid var(--border)', color: 'var(--text-primary)' }}>Cancelar</button>
                                <button type="submit" className="btn btn-primary">Registrar</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
