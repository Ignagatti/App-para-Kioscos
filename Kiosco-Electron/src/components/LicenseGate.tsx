import React, { useState } from 'react';
import { Lock, KeyRound, RefreshCw, ShieldAlert, Copy, Check, FileKey2 } from 'lucide-react';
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
                setError(next.message || 'La licencia sigue pendiente de renovación.');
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
            padding: '24px',
            boxSizing: 'border-box',
        }}>
            <div style={{
                width: '100%',
                maxWidth: '480px',
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border)',
                borderRadius: '20px',
                padding: '34px',
                boxShadow: '0 24px 48px rgba(0, 0, 0, 0.45)',
            }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginBottom: '24px' }}>
                    <div style={{
                        width: '60px',
                        height: '60px',
                        borderRadius: '16px',
                        backgroundColor: isActivationNeeded ? 'rgba(45, 122, 95, 0.16)' : 'rgba(196, 77, 77, 0.16)',
                        color: isActivationNeeded ? 'var(--primary-light)' : 'var(--danger-light)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginBottom: '16px',
                    }}>
                        {isActivationNeeded ? <KeyRound size={30} /> : <Lock size={30} />}
                    </div>

                    <h2 style={{ margin: '0 0 8px', fontSize: '1.45rem' }}>
                        {titleMap[status.status]}
                    </h2>

                    {status.kiosco && (
                        <div style={{ fontSize: '0.88rem', color: 'var(--primary-light)', fontWeight: 600, marginBottom: '8px' }}>
                            Comercio: {status.kiosco}
                        </div>
                    )}

                    <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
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
                    <form onSubmit={handleActivate} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                        <div>
                            <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                                Código de Activación
                            </label>
                            <input
                                type="text"
                                placeholder="Ej: KIOSCO-A7F3-9B2C"
                                value={codigo}
                                onChange={(e) => setCodigo(e.target.value.toUpperCase())}
                                autoFocus
                                style={{
                                    width: '100%',
                                    padding: '13px 14px',
                                    backgroundColor: 'var(--bg-main)',
                                    border: '1px solid var(--border)',
                                    borderRadius: '10px',
                                    color: 'var(--text-primary)',
                                    fontSize: '1.05rem',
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
                            className="btn btn-primary"
                            style={{ padding: '13px', fontSize: '1rem', fontWeight: 700, borderRadius: '10px' }}
                        >
                            {loading ? 'Activando...' : 'Activar Computadora'}
                        </button>
                    </form>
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
                            Ingresar un nuevo código de activación
                        </button>
                    </div>
                )}

                <div style={{ marginTop: '14px' }}>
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
                </div>

                <div style={{
                    marginTop: '20px',
                    paddingTop: '16px',
                    borderTop: '1px solid var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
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
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', textAlign: 'center', opacity: 0.85 }}>
                        Tus productos, ventas y cuentas de clientes están guardados de forma segura y no se pierden.
                    </div>
                </div>
            </div>
        </div>
    );
}
