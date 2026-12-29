import { useState, useEffect } from 'react';
import { Keyboard, RotateCcw, HardDrive, Download, FolderOpen } from 'lucide-react';
import type { Shortcuts } from '../hooks/useShortcuts';
import { DEFAULT_SHORTCUTS } from '../hooks/useShortcuts';
import Swal from 'sweetalert2';
import withReactContent from 'sweetalert2-react-content';

const MySwal = withReactContent(Swal);

interface ConfiguracionProps {
    shortcuts: Shortcuts;
    onShortcutChange: (key: keyof Shortcuts, value: string) => void;
    onReset: () => void;
}

const formatKey = (key: string): string => {
    if (key === ' ') return 'Espacio';
    if (key === 'ArrowUp') return '↑';
    if (key === 'ArrowDown') return '↓';
    if (key === 'ArrowLeft') return '←';
    if (key === 'ArrowRight') return '→';
    if (key === 'Control') return 'Ctrl';
    if (key === 'Alt') return 'Alt';
    if (key === 'Shift') return 'Shift';
    if (key.length === 1) return key.toUpperCase();
    return key;
};

const SHORTCUT_DEFS: { key: keyof Shortcuts; label: string; description: string }[] = [
    { key: 'tabVentas',       label: 'Ir a Ventas',               description: 'Navegar a la pantalla de ventas' },
    { key: 'tabCaja',         label: 'Ir a Caja',                 description: 'Navegar a la caja registradora' },
    { key: 'tabInventario',   label: 'Ir a Inventario',           description: 'Navegar al inventario de productos' },
    { key: 'tabProveedores',  label: 'Ir a Proveedores',           description: 'Navegar a la lista de proveedores' },
    { key: 'tabClientes',     label: 'Ir a Clientes/Fiados',      description: 'Navegar a la lista de clientes' },
    { key: 'tabReportes',       label: 'Ir a Reportes',             description: 'Navegar a los reportes' },
    { key: 'tabEstadisticas',   label: 'Ir a Estadísticas',         description: 'Navegar al panel de estadísticas' },
    { key: 'pagarEfectivo',     label: 'Cobro rápido en Efectivo',  description: 'Cobra el carrito actual en efectivo sin abrir el modal' },
];

export default function Configuracion({ shortcuts, onShortcutChange, onReset }: ConfiguracionProps) {
    const [listening, setListening] = useState<keyof Shortcuts | null>(null);
    const [backupInfo, setBackupInfo] = useState<{ folder: string; lastBackup: string | null; count: number } | null>(null);
    const [exportingBackup, setExportingBackup] = useState(false);

    useEffect(() => {
        window.api.backup?.getInfo?.().then(setBackupInfo).catch(() => {});
    }, []);

    const handleExportBackup = async () => {
        if (!window.api.backup?.exportBackup) return;
        setExportingBackup(true);
        try {
            const res = await window.api.backup.exportBackup();
            if (!res.canceled && res.filePath) {
                MySwal.fire({
                    icon: 'success',
                    title: 'Copia de seguridad guardada',
                    text: `Se guardó correctamente en:\n${res.filePath}`,
                    background: 'var(--bg-card)',
                    color: 'var(--text-primary)',
                    confirmButtonColor: '#2d7a5f',
                });
            }
        } catch (err) {
            console.error('Error exportando respaldo:', err);
            MySwal.fire({
                icon: 'error',
                title: 'Error al exportar',
                text: 'No se pudo generar la copia de seguridad.',
                background: 'var(--bg-card)',
                color: 'var(--text-primary)',
            });
        } finally {
            setExportingBackup(false);
        }
    };

    const handleOpenBackupFolder = async () => {
        await window.api.backup?.openFolder?.();
    };

    // Global capture-phase listener — fires before App.tsx's handler so F1-F5 don't switch tabs
    useEffect(() => {
        if (!listening) return;

        const capture = (e: KeyboardEvent) => {
            e.preventDefault();
            e.stopPropagation();

            if (e.key !== 'Escape') {
                // Warn if the key is already used by another shortcut
                const conflict = (Object.keys(shortcuts) as (keyof Shortcuts)[]).find(
                    k => k !== listening && shortcuts[k] === e.key
                );
                if (conflict) {
                    const conflictLabel = SHORTCUT_DEFS.find(d => d.key === conflict)?.label ?? conflict;
                    MySwal.fire({
                        icon: 'warning',
                        title: 'Tecla en uso',
                        text: `"${formatKey(e.key)}" ya está asignada a "${conflictLabel}". Elegí otra.`,
                        background: 'var(--bg-card)',
                        color: 'var(--text-primary)',
                        confirmButtonColor: '#2d7a5f',
                        timer: 3000,
                        showConfirmButton: false,
                    });
                } else {
                    onShortcutChange(listening, e.key);
                }
            }
            setListening(null);
        };

        // Small delay so the button click itself doesn't get captured
        const id = setTimeout(() => {
            window.addEventListener('keydown', capture, { capture: true, once: true });
        }, 80);

        return () => {
            clearTimeout(id);
            window.removeEventListener('keydown', capture, { capture: true });
        };
    }, [listening]);

    const handleReset = async () => {
        const { isConfirmed } = await MySwal.fire({
            title: '¿Restaurar teclas?',
            text: 'Se volverán a los valores por defecto (F1–F5, F12).',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: '#2d7a5f',
            cancelButtonColor: '#3a3f3c',
            confirmButtonText: 'Sí, restaurar',
            cancelButtonText: 'Cancelar',
            background: 'var(--bg-card)',
            color: 'var(--text-primary)',
        });
        if (isConfirmed) onReset();
    };

    const navDefs = SHORTCUT_DEFS.slice(0, 7);
    const salesDefs = SHORTCUT_DEFS.slice(7);

    return (
        <div style={{ height: '100%', overflowY: 'auto' }}>
            <div style={{ maxWidth: '700px' }}>

                {/* Copias de seguridad */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '16px' }}>
                    <HardDrive size={26} color="var(--primary)" />
                    <div>
                        <h3 style={{ margin: 0, fontSize: '1.25rem' }}>Copia de Seguridad</h3>
                        <p style={{ margin: '4px 0 0', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                            El sistema guarda un respaldo automático diario (últimos 7 días). Podés exportar una copia a un pendrive o carpeta de Google Drive.
                        </p>
                    </div>
                </div>

                <Section title="Respaldo de Base de Datos" style={{ marginBottom: '32px' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                        <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                            {backupInfo?.lastBackup ? (
                                <>Último respaldo automático: <strong style={{ color: 'var(--text-primary)' }}>{backupInfo.lastBackup}</strong> ({backupInfo.count} {backupInfo.count === 1 ? 'archivo' : 'archivos'} guardados)</>
                            ) : (
                                <>Respaldo automático diario activo al abrir el programa.</>
                            )}
                        </div>
                        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                            <button
                                className="btn btn-primary"
                                onClick={handleExportBackup}
                                disabled={exportingBackup}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                            >
                                <Download size={16} />
                                {exportingBackup ? 'Guardando...' : 'Exportar copia de seguridad (.db)'}
                            </button>
                            <button
                                className="btn"
                                onClick={handleOpenBackupFolder}
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                    backgroundColor: 'transparent',
                                    border: '1px solid var(--border)',
                                    color: 'var(--text-primary)',
                                }}
                            >
                                <FolderOpen size={16} />
                                Abrir carpeta de respaldos
                            </button>
                        </div>
                    </div>
                </Section>

                {/* Header */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '28px' }}>
                    <Keyboard size={28} color="var(--primary)" />
                    <div>
                        <h3 style={{ margin: 0, fontSize: '1.25rem' }}>Atajos de Teclado</h3>
                        <p style={{ margin: '4px 0 0', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                            Hacé clic en <strong>Cambiar</strong> y presioná la tecla que quieras usar. Escape cancela.
                        </p>
                    </div>
                </div>

                {/* Navegación */}
                <Section title="Navegación">
                    {navDefs.map(def => (
                        <ShortcutRow
                            key={def.key}
                            label={def.label}
                            description={def.description}
                            currentKey={shortcuts[def.key]}
                            defaultKey={DEFAULT_SHORTCUTS[def.key]}
                            isListening={listening === def.key}
                            onCapture={() => setListening(def.key)}
                        />
                    ))}
                </Section>

                {/* Ventas */}
                <Section title="Ventas" style={{ marginTop: '16px' }}>
                    {salesDefs.map(def => (
                        <ShortcutRow
                            key={def.key}
                            label={def.label}
                            description={def.description}
                            currentKey={shortcuts[def.key]}
                            defaultKey={DEFAULT_SHORTCUTS[def.key]}
                            isListening={listening === def.key}
                            onCapture={() => setListening(def.key)}
                        />
                    ))}
                </Section>

                {/* Reset */}
                <button
                    className="btn"
                    onClick={handleReset}
                    style={{
                        marginTop: '24px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        backgroundColor: 'transparent',
                        border: '1px solid var(--border)',
                        color: 'var(--text-secondary)',
                    }}
                >
                    <RotateCcw size={15} />
                    Restaurar teclas por defecto
                </button>
            </div>
        </div>
    );
}

// ─── Sub-components ────────────────────────────────────────────────────────────

function Section({ title, children, style }: { title: string; children: React.ReactNode; style?: React.CSSProperties }) {
    return (
        <div
            className="stat-card"
            style={{ ...style, padding: '20px 24px' }}
        >
            <h4 style={{
                margin: '0 0 12px',
                fontSize: '0.75rem',
                color: 'var(--text-secondary)',
                textTransform: 'uppercase',
                letterSpacing: '1.5px',
                fontWeight: 700,
            }}>
                {title}
            </h4>
            {children}
        </div>
    );
}

interface ShortcutRowProps {
    label: string;
    description: string;
    currentKey: string;
    defaultKey: string;
    isListening: boolean;
    onCapture: () => void;
}

function ShortcutRow({ label, description, currentKey, defaultKey, isListening, onCapture }: ShortcutRowProps) {
    const isModified = currentKey !== defaultKey;

    return (
        <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 0',
            borderBottom: '1px solid var(--border)',
        }}>
            <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>{label}</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                    {description}
                </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0, marginLeft: '16px' }}>
                {isListening ? (
                    <span style={{
                        padding: '6px 14px',
                        backgroundColor: 'rgba(45, 122, 95, 0.16)',
                        border: '2px solid var(--primary)',
                        borderRadius: '8px',
                        fontSize: '0.8rem',
                        color: 'var(--primary-light)',
                        minWidth: '140px',
                        textAlign: 'center',
                    }}>
                        Presioná una tecla...
                    </span>
                ) : (
                    <kbd style={{
                        padding: '5px 14px',
                        backgroundColor: 'var(--bg-main)',
                        border: `1px solid ${isModified ? 'var(--primary)' : 'var(--border)'}`,
                        borderRadius: '6px',
                        fontSize: '0.875rem',
                        fontFamily: 'monospace',
                        fontWeight: 700,
                        color: isModified ? 'var(--primary-light)' : 'var(--text-primary)',
                        minWidth: '52px',
                        textAlign: 'center',
                        display: 'inline-block',
                    }}>
                        {formatKey(currentKey)}
                    </kbd>
                )}

                <button
                    className="btn"
                    onClick={onCapture}
                    disabled={isListening}
                    style={{
                        padding: '6px 14px',
                        fontSize: '0.8rem',
                        backgroundColor: 'var(--bg-card)',
                        border: '1px solid var(--border)',
                        color: 'var(--text-primary)',
                    }}
                >
                    Cambiar
                </button>
            </div>
        </div>
    );
}
