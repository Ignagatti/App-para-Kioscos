import React, { useState, useMemo } from 'react';
import { Lock, KeyRound, RefreshCw, ShieldAlert, Copy, Check, FileKey2, QrCode } from 'lucide-react';
import qrcode from 'qrcode-generator';
import type { LicenseStatus } from '../types/electron';

interface LicenseGateProps {
    status: LicenseStatus;
    onUpdated: (next: LicenseStatus) => void;
}

export default function LicenseGate({ status, onUpdated }: LicenseGateProps) {
    const [codigo, setCodigo] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [showCodeInput, setShowCodeInput] = useState(false);

    const isActivationNeeded =
        showCodeInput ||
        status.status === 'UNACTIVATED' ||
        status.status === 'HWID_MISMATCH' ||
        status.status === 'INVALID_SIGNATURE';

    const pcQrDataUri = useMemo(() => {
        try {
            const payload = `KG1|${status.hwid}|${(status.hostname || '').slice(0, 40)}`;
            const qr = qrcode(0, 'M');
            qr.addData(payload);
            qr.make();
            return qr.createDataURL(6, 4);
        } catch {
            return '';
        }
    }, [status.hwid, status.hostname]);

    const handleActivate = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!codigo.trim() || !window.api.license) return;
        setLoading(true);
        setError(null);
        try {
            const res = await window.api.license.activate(codigo.trim());
            onUpdated(res.status);
            if (!res.ok) {
                setError(res.error || 'No se pudo activar el código.');
            }
        } catch (err: any) {
            setError(err?.message || 'Error al conectar con el servidor.');
        } finally {
            setLoading(false);
        }
    };

    const handleRefresh = async () => {
        if (!window.api.license) return;
        setLoading(true);
        setError(null);
        try {
            const next = await window.api.license.refresh();
            onUpdated(next);
            if (!next.allowed) {
                setError(next.message || 'Todavía no figura activa en el servidor. Escaneá el QR o verificá tu pago.');
            }
        } catch (err: any) {
            setError(err?.message || 'Sin conexión con el servidor de licencias.');
        } finally {
            setLoading(false);
        }
    };

    const handleCopyHwid = () => {
        navigator.clipboard?.writeText(status.hwid).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
    };

    const handleImportOffline = async () => {
        if (!window.api.license?.importOffline) return;
        setLoading(true);
        setError(null);
        try {
            const res = await window.api.license.importOffline();
            if (res.canceled) return;
            onUpdated(res.status);
            if (!res.ok) {
                setError(res.error || 'El archivo de licencia offline no es válido.');
            }
        } catch (err: any) {
            setError(err?.message || 'Error al importar el archivo de licencia.');
        } finally {
            setLoading(false);
        }
    };

    const titleMap: Record<LicenseStatus['status'], string> = {
        VALID: 'Licencia Activa',
        UNACTIVATED: 'Activación de Kiosco Go',
        EXPIRED: 'Abono Mensual Vencido',
        SUSPENDED: 'Licencia Suspendida',
        HWID_MISMATCH: 'Equipo No Autorizado',
        CLOCK_TAMPERED: 'Error en Fecha/Hora del Sistema',
        INVALID_SIGNATURE: 'Licencia Inválida',
    };

    return (
        <div style={{
            height: '100vh',
            width: '100vw',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'var(--bg-main)',
            color: 'var(--text-primary)',
            padding: '20px',
            boxSizing: 'border-box',
            overflowY: 'auto',
        }}>
            <div style={{
                width: '100%',
                maxWidth: isActivationNeeded ? '740px' : '480px',
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border)',
                borderRadius: '20px',
                padding: '28px 30px',
                boxShadow: '0 24px 48px rgba(0, 0, 0, 0.45)',
                maxHeight: '94vh',
                overflowY: 'auto',
            }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginBottom: '20px' }}>
                    <div style={{
                        width: '54px',
                        height: '54px',
                        borderRadius: '14px',
                        backgroundColor: isActivationNeeded ? 'rgba(45, 122, 95, 0.16)' : 'rgba(196, 77, 77, 0.16)',
                        color: isActivationNeeded ? 'var(--primary-light)' : 'var(--danger-light)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginBottom: '12px',
                    }}>
                        {isActivationNeeded ? <KeyRound size={26} /> : <Lock size={26} />}
                    </div>

                    <h2 style={{ margin: '0 0 6px', fontSize: '1.4rem' }}>
                        {titleMap[status.status]}
                    </h2>

                    {status.kiosco && (
                        <div style={{ fontSize: '0.88rem', color: 'var(--primary-light)', fontWeight: 600, marginBottom: '6px' }}>
                            Comercio: {status.kiosco}
                        </div>
                    )}

                    <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-secondary)', lineHeight: 1.45, maxWidth: '540px' }}>
                        {status.message}
                    </p>
                </div>

                {error && (
                    <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '10px 14px',
                        borderRadius: '10px',
                        backgroundColor: 'rgba(196, 77, 77, 0.14)',
                        border: '1px solid var(--danger)',
                        color: 'var(--danger-light)',
                        fontSize: '0.85rem',
                        marginBottom: '16px',
                    }}>
                        <ShieldAlert size={16} style={{ flexShrink: 0 }} />
                        <span>{error}</span>
                    </div>
                )}

                {isActivationNeeded ? (
                    <div style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                        gap: '22px',
                        alignItems: 'center',
                    }}>
                        {/* Opción 1: Escanear QR desde el celular en /admin */}
                        <div style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            padding: '16px',
                            borderRadius: '14px',
                            backgroundColor: 'var(--bg-main)',
                            border: '1px solid var(--border)',
                            textAlign: 'center',
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.84rem', fontWeight: 700, color: 'var(--primary-light)', marginBottom: '10px' }}>
                                <QrCode size={16} />
                                Opción rápida: Escaneá desde tu celular
                            </div>
                            {pcQrDataUri && (
                                <div style={{ backgroundColor: '#fff', padding: '10px', borderRadius: '12px', marginBottom: '10px' }}>
                                    <img
                                        src={pcQrDataUri}
                                        alt="QR de activación de esta PC"
                                        style={{ width: '175px', height: '175px', display: 'block', imageRendering: 'pixelated' }}
                                    />
                                </div>
                            )}
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: '12px', lineHeight: 1.4 }}>
                                Abrí <strong>/admin</strong> en tu celular, tocá <strong>Escanear QR</strong> y luego presioná el botón de abajo:
                            </div>
                            <button
                                type="button"
                                onClick={handleRefresh}
                                disabled={loading}
                                className="btn btn-primary"
                                style={{
                                    width: '100%',
                                    padding: '11px',
                                    fontSize: '0.92rem',
                                    fontWeight: 700,
                                    borderRadius: '10px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '7px',
                                }}
                            >
                                <RefreshCw size={16} />
                                {loading ? 'Verificando...' : 'Ya la vinculé — Entrar'}
                            </button>
                        </div>

                        {/* Opción 2: Código manual + Archivo offline */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                            <form onSubmit={handleActivate} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                <div>
                                    <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.84rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                                        O ingresá un código de activación:
                                    </label>
                                    <input
                                        type="text"
                                        placeholder="Ej: KIOSCO-A7F3-9B2C"
                                        value={codigo}
                                        onChange={(e) => setCodigo(e.target.value.toUpperCase())}
                                        style={{
                                            width: '100%',
                                            padding: '12px 14px',
                                            backgroundColor: 'var(--bg-main)',
                                            border: '1px solid var(--border)',
                                            borderRadius: '10px',
                                            color: 'var(--text-primary)',
                                            fontSize: '1.02rem',
                                            fontFamily: 'monospace',
                                            letterSpacing: '1px',
                                            textAlign: 'center',
                                            boxSizing: 'border-box',
                                        }}
                                    />
                                </div>
                                <button
                                    type="submit"
                                    disabled={loading || !codigo.trim()}
                                    className="btn"
                                    style={{
                                        padding: '12px',
                                        fontSize: '0.95rem',
                                        fontWeight: 700,
                                        borderRadius: '10px',
                                        backgroundColor: 'rgba(45, 122, 95, 0.2)',
                                        border: '1px solid var(--primary)',
                                        color: 'var(--primary-light)',
                                        opacity: (loading || !codigo.trim()) ? 0.5 : 1,
                                    }}
                                >
                                    {loading ? 'Activando...' : 'Activar con Código'}
                                </button>
                            </form>

                            <div style={{ borderTop: '1px solid var(--border)', paddingTop: '12px' }}>
                                <button
                                    type="button"
                                    onClick={handleImportOffline}
                                    disabled={loading}
                                    className="btn"
                                    style={{
                                        width: '100%',
                                        padding: '11px 14px',
                                        fontSize: '0.86rem',
                                        backgroundColor: 'transparent',
                                        border: '1px solid var(--border)',
                                        color: 'var(--text-secondary)',
                                        borderRadius: '10px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: '7px',
                                    }}
                                >
                                    <FileKey2 size={16} />
                                    Cargar licencia offline (.lic)
                                </button>
                            </div>
                        </div>
                    </div>
                ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        <button
                            onClick={handleRefresh}
                            disabled={loading}
                            className="btn btn-primary"
                            style={{
                                padding: '14px',
                                fontSize: '1rem',
                                fontWeight: 700,
                                borderRadius: '10px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '8px',
                            }}
                        >
                            <RefreshCw size={18} />
                            {loading ? 'Verificando...' : 'Ya pagué — Verificar ahora'}
                        </button>
                        <button
                            type="button"
                            onClick={handleImportOffline}
                            disabled={loading}
                            className="btn"
                            style={{
                                width: '100%',
                                padding: '10px 14px',
                                fontSize: '0.85rem',
                                backgroundColor: 'transparent',
                                border: '1px solid var(--border)',
                                color: 'var(--text-secondary)',
                                borderRadius: '10px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '7px',
                            }}
                        >
                            <FileKey2 size={16} />
                            Cargar archivo de licencia offline (.lic)
                        </button>
                        <button
                            type="button"
                            onClick={() => { setShowCodeInput(true); setError(null); }}
                            style={{
                                background: 'transparent',
                                border: 'none',
                                color: 'var(--text-secondary)',
                                fontSize: '0.82rem',
                                cursor: 'pointer',
                                textDecoration: 'underline',
                                padding: '4px',
                            }}
                        >
                            Mostrar QR de esta PC o ingresar un nuevo código
                        </button>
                    </div>
                )}

                <div style={{
                    marginTop: '18px',
                    paddingTop: '14px',
                    borderTop: '1px solid var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        <span>ID de Equipo (HWID):</span>
                        <button
                            type="button"
                            onClick={handleCopyHwid}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                background: 'var(--bg-main)',
                                border: '1px solid var(--border)',
                                color: 'var(--text-primary)',
                                borderRadius: '6px',
                                padding: '4px 8px',
                                fontFamily: 'monospace',
                                fontSize: '0.76rem',
                                cursor: 'pointer',
                            }}
                        >
                            {status.hwid.slice(0, 12)}…
                            {copied ? <Check size={13} color="var(--success-light)" /> : <Copy size={13} />}
                        </button>
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textAlign: 'center', opacity: 0.85 }}>
                        Tus productos, ventas y cuentas de clientes están guardados de forma segura y no se pierden.
                    </div>
                </div>
            </div>
        </div>
    );
}
