import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import https from 'https';
import http from 'http';
import { execFileSync } from 'child_process';
import { app, dialog } from 'electron';

// ═══════════════════════════════════════════════════════════════════════════
// CONFIGURACIÓN DEL SERVIDOR DE LICENCIAS (Cloudflare Worker)
// Completar estos 2 valores luego de correr `license-server/DEPLOY.md`
// ═══════════════════════════════════════════════════════════════════════════
const DEFAULT_SERVER_URL = 'https://kiosco-licencias.kioscopro-arg.workers.dev';
const DEFAULT_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA+dyJfC5kAHYEO3D2mQVd6jwaDFaZ8CWa1M9cE5KZhS8=
-----END PUBLIC KEY-----`;

export type LicenseStateCode =
    | 'VALID'
    | 'UNACTIVATED'
    | 'EXPIRED'
    | 'SUSPENDED'
    | 'HWID_MISMATCH'
    | 'CLOCK_TAMPERED'
    | 'INVALID_SIGNATURE';

export interface LicenseStatus {
    status: LicenseStateCode;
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

interface StoredLicenseFile {
    payload: string;
    signature: string;
    lastSeenMs: number;
    lastSeenCheck: string;
    lastServerSyncMs?: number;
}

interface LicensePayload {
    v: number;
    licenseId: number;
    kiosco: string;
    hwid: string;
    estado: 'ACTIVA' | 'SUSPENDIDA' | 'PENDIENTE';
    expiresAt: string;
    venceEl: string;
    issuedAt: string;
}

let cachedHwid: string | null = null;

function getServerUrl(): string {
    const raw = !app.isPackaged && process.env.KIOSCO_LICENSE_URL
        ? process.env.KIOSCO_LICENSE_URL
        : DEFAULT_SERVER_URL;
    return raw.replace(/\/+$/, '');
}

function getPublicKeyPem(): string {
    const raw = !app.isPackaged && process.env.KIOSCO_LICENSE_PUBLIC_KEY
        ? process.env.KIOSCO_LICENSE_PUBLIC_KEY
        : DEFAULT_PUBLIC_KEY_PEM;
    return raw.trim();
}

function isConfigured(): boolean {
    const pub = getPublicKeyPem();
    const url = getServerUrl();
    return !pub.includes('REEMPLAZAR') && !url.includes('REEMPLAZAR');
}

function getLicenseFilePath(): string {
    const dir = path.join(app.getPath('appData'), 'KioscoApp');
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
    return path.join(dir, 'license.json');
}

function readWindowsMachineGuid(): string {
    if (process.platform !== 'win32') return '';
    try {
        const out = execFileSync(
            'reg',
            ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
            { encoding: 'utf8', timeout: 2000, windowsHide: true }
        );
        const match = out.match(/MachineGuid\s+REG_SZ\s+([^\r\n]+)/i);
        return match ? match[1].trim() : '';
    } catch {
        return '';
    }
}

export function getMachineHwid(): string {
    if (cachedHwid) return cachedHwid;
    const guid = readWindowsMachineGuid();
    const cpuModel = os.cpus()?.[0]?.model || '';
    const fingerprint = guid
        ? `win:${guid}|${os.arch()}|${cpuModel}`
        : `fallback:${os.hostname()}|${os.platform()}|${os.arch()}|${cpuModel}`;
    cachedHwid = crypto.createHash('sha256').update(fingerprint).digest('hex').slice(0, 32).toUpperCase();
    return cachedHwid;
}

function computeClockCheck(hwid: string, ts: number): string {
    return crypto.createHash('sha256').update(`${hwid}:${ts}:kp-clock-v1`).digest('hex');
}

function readStoredLicense(): StoredLicenseFile | null {
    try {
        const filePath = getLicenseFilePath();
        if (!fs.existsSync(filePath)) return null;
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw) as StoredLicenseFile;
        if (!parsed.payload || !parsed.signature) return null;
        return parsed;
    } catch {
        return null;
    }
}

function writeStoredLicense(payload: string, signature: string, nowMs: number, lastServerSyncMs?: number): void {
    const hwid = getMachineHwid();
    const prev = readStoredLicense();
    const data: StoredLicenseFile = {
        payload,
        signature,
        lastSeenMs: nowMs,
        lastSeenCheck: computeClockCheck(hwid, nowMs),
        lastServerSyncMs: lastServerSyncMs ?? prev?.lastServerSyncMs ?? 0,
    };
    fs.writeFileSync(getLicenseFilePath(), JSON.stringify(data, null, 2), 'utf8');
}

function verifyEd25519(payload: string, signatureB64: string, publicKeyPem: string): boolean {
    try {
        const sigBuf = Buffer.from(signatureB64, 'base64');
        return crypto.verify(null, Buffer.from(payload, 'utf8'), publicKeyPem, sigBuf);
    } catch {
        return false;
    }
}

function postJson(urlStr: string, bodyObj: Record<string, unknown>, timeoutMs = 6000): Promise<{ status: number; data: any }> {
    return new Promise((resolve, reject) => {
        const parsedUrl = new URL(urlStr);
        const body = JSON.stringify(bodyObj);
        const transport = parsedUrl.protocol === 'https:' ? https : http;

        const req = transport.request(
            {
                hostname: parsedUrl.hostname,
                port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
                path: parsedUrl.pathname + parsedUrl.search,
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(body),
                },
                timeout: timeoutMs,
            },
            (res) => {
                let raw = '';
                res.on('data', (chunk) => (raw += chunk));
                res.on('end', () => {
                    try {
                        resolve({ status: res.statusCode || 0, data: JSON.parse(raw) });
                    } catch {
                        reject(new Error('Respuesta inválida del servidor de licencias.'));
                    }
                });
            }
        );

        req.on('timeout', () => {
            req.destroy();
            reject(new Error('Tiempo de espera agotado al conectar con el servidor.'));
        });
        req.on('error', (err) => reject(err));
        req.write(body);
        req.end();
    });
}

export function evaluateLocalLicense(nowOverrideMs?: number): LicenseStatus {
    const hwid = getMachineHwid();
    const hostname = os.hostname();

    // En desarrollo local (sin configurar claves ni forzar licencia), no bloquea el flujo de trabajo
    if (!app.isPackaged && process.env.ENFORCE_LICENSE !== 'true' && !isConfigured()) {
        return {
            status: 'VALID',
            allowed: true,
            mode: 'dev',
            hwid,
            hostname,
            kiosco: 'Modo Desarrollo',
            venceEl: 'Sin vencimiento',
            daysRemaining: 999,
            expiringSoon: false,
        };
    }

    const stored = readStoredLicense();
    if (!stored) {
        return {
            status: 'UNACTIVATED',
            allowed: false,
            mode: 'production',
            hwid,
            hostname,
            message: 'Esta computadora todavía no fue activada. Escaneá el QR desde tu celular en /admin o ingresá un código de activación.',
        };
    }

    const pubPem = getPublicKeyPem();
    if (!verifyEd25519(stored.payload, stored.signature, pubPem)) {
        return {
            status: 'INVALID_SIGNATURE',
            allowed: false,
            mode: 'production',
            hwid,
            hostname,
            message: 'La firma de la licencia local es inválida o fue alterada.',
        };
    }

    let parsed: LicensePayload;
    try {
        parsed = JSON.parse(stored.payload) as LicensePayload;
    } catch {
        return {
            status: 'INVALID_SIGNATURE',
            allowed: false,
            mode: 'production',
            hwid,
            hostname,
            message: 'Archivo de licencia corrupto.',
        };
    }

    if (parsed.hwid !== hwid) {
        return {
            status: 'HWID_MISMATCH',
            allowed: false,
            mode: 'production',
            hwid,
            hostname,
            kiosco: parsed.kiosco,
            message: 'Esta licencia pertenece a otra computadora. Escaneá este QR desde /admin para vincular este equipo.',
        };
    }

    if (parsed.estado === 'SUSPENDIDA') {
        return {
            status: 'SUSPENDED',
            allowed: false,
            mode: 'production',
            hwid,
            hostname,
            kiosco: parsed.kiosco,
            venceEl: parsed.venceEl,
            message: 'La licencia de este comercio se encuentra suspendida. Contactá a soporte para reactivarla.',
        };
    }

    const nowMs = nowOverrideMs ?? Date.now();
    const expectedCheck = computeClockCheck(hwid, stored.lastSeenMs);
    const clockSkewToleranceMs = 5 * 60 * 1000; // 5 minutos de tolerancia

    if (stored.lastSeenCheck !== expectedCheck || nowMs + clockSkewToleranceMs < stored.lastSeenMs) {
        return {
            status: 'CLOCK_TAMPERED',
            allowed: false,
            mode: 'production',
            hwid,
            hostname,
            kiosco: parsed.kiosco,
            venceEl: parsed.venceEl,
            message: 'Se detectó un cambio hacia atrás en la fecha/hora de Windows. Corregí el reloj y tocá "Verificar ahora".',
        };
    }

    // Actualizar lastSeenMs si el reloj avanzó
    if (nowMs > stored.lastSeenMs) {
        try {
            writeStoredLicense(stored.payload, stored.signature, nowMs);
        } catch {
            /* ignorar error de escritura puntual */
        }
    }

    const expiresMs = new Date(parsed.expiresAt).getTime();
    if (isNaN(expiresMs) || nowMs > expiresMs) {
        return {
            status: 'EXPIRED',
            allowed: false,
            mode: 'production',
            hwid,
            hostname,
            kiosco: parsed.kiosco,
            venceEl: parsed.venceEl,
            daysRemaining: 0,
            message: `Tu abono venció el ${parsed.venceEl}. Si ya abonaste, conectate a internet y tocá "Verificar ahora".`,
        };
    }

    const daysRemaining = Math.max(1, Math.ceil((expiresMs - nowMs) / (86400 * 1000)));
    return {
        status: 'VALID',
        allowed: true,
        mode: 'production',
        hwid,
        hostname,
        kiosco: parsed.kiosco,
        venceEl: parsed.venceEl,
        daysRemaining,
        expiringSoon: daysRemaining <= 4,
    };
}

export async function activateLicense(codigo: string): Promise<{ ok: boolean; status: LicenseStatus; error?: string }> {
    const hwid = getMachineHwid();
    if (!isConfigured()) {
        return {
            ok: false,
            status: evaluateLocalLicense(),
            error: 'El servidor de licencias todavía no está configurado en esta compilación.',
        };
    }

    try {
        const res = await postJson(`${getServerUrl()}/api/activate`, {
            codigo: codigo.trim().toUpperCase(),
            hwid,
            hostname: os.hostname(),
        });

        if (!res.data?.ok || !res.data?.license) {
            return {
                ok: false,
                status: evaluateLocalLicense(),
                error: res.data?.error || 'No se pudo activar el código.',
            };
        }

        const { payload, signature } = res.data.license;
        if (!verifyEd25519(payload, signature, getPublicKeyPem())) {
            return {
                ok: false,
                status: evaluateLocalLicense(),
                error: 'La firma devuelta por el servidor no coincide con la clave pública.',
            };
        }

        const serverTime = typeof res.data.serverTime === 'number' ? res.data.serverTime : Date.now();
        writeStoredLicense(payload, signature, serverTime, serverTime);
        const status = evaluateLocalLicense(serverTime);
        return { ok: status.allowed, status, error: status.allowed ? undefined : status.message };
    } catch (err: any) {
        return {
            ok: false,
            status: evaluateLocalLicense(),
            error: err?.message || 'Error de conexión con el servidor de licencias.',
        };
    }
}

const SYNC_COOLDOWN_MS = 12 * 60 * 60 * 1000; // 12 horas entre consultas automáticas

export async function refreshLicenseFromServer(force = false): Promise<LicenseStatus> {
    if (!isConfigured()) {
        return evaluateLocalLicense();
    }

    // Optimización de cuota: si la licencia local está válida, no vence pronto y ya se verificó
    // hace menos de 12 horas, no consultamos el servidor salvo que el usuario toque "Verificar".
    if (!force) {
        const local = evaluateLocalLicense();
        const stored = readStoredLicense();
        const lastSync = stored?.lastServerSyncMs || 0;
        if (local.allowed && !local.expiringSoon && lastSync > 0 && (Date.now() - lastSync) < SYNC_COOLDOWN_MS) {
            return local;
        }
    }

    const hwid = getMachineHwid();
    try {
        const res = await postJson(`${getServerUrl()}/api/verify`, {
            hwid,
            hostname: os.hostname(),
        });

        if (res.data?.ok && res.data?.license) {
            const { payload, signature } = res.data.license;
            if (verifyEd25519(payload, signature, getPublicKeyPem())) {
                const serverTime = typeof res.data.serverTime === 'number' ? res.data.serverTime : Date.now();
                writeStoredLicense(payload, signature, serverTime, serverTime);
                return evaluateLocalLicense(serverTime);
            }
        } else if (res.status === 404 && res.data?.status === 'UNACTIVATED') {
            // Si la licencia fue eliminada del servidor, limpiamos el archivo local para poder ingresar un código nuevo
            try {
                const filePath = getLicenseFilePath();
                if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
            } catch { /* ignorar */ }
            return evaluateLocalLicense();
        }
    } catch {
        // Sin internet: seguimos evaluando la licencia local firmada (modo offline)
    }

    return evaluateLocalLicense();
}

export async function importOfflineLicenseFile(): Promise<{ ok: boolean; canceled?: boolean; status: LicenseStatus; error?: string }> {
    const pick = await dialog.showOpenDialog({
        title: 'Seleccionar archivo de licencia offline (.lic)',
        properties: ['openFile'],
        filters: [{ name: 'Licencia Kiosco Go', extensions: ['lic', 'json'] }],
    });

    if (pick.canceled || !pick.filePaths || pick.filePaths.length === 0) {
        return { ok: false, canceled: true, status: evaluateLocalLicense() };
    }

    try {
        const raw = fs.readFileSync(pick.filePaths[0], 'utf8');
        const parsedFile = JSON.parse(raw) as { payload?: string; signature?: string; serverTime?: number };
        if (!parsedFile.payload || !parsedFile.signature) {
            return { ok: false, status: evaluateLocalLicense(), error: 'El archivo seleccionado no es una licencia válida.' };
        }

        if (!verifyEd25519(parsedFile.payload, parsedFile.signature, getPublicKeyPem())) {
            return { ok: false, status: evaluateLocalLicense(), error: 'La firma criptográfica del archivo es inválida o fue modificada.' };
        }

        const payloadObj = JSON.parse(parsedFile.payload) as LicensePayload;
        const hwid = getMachineHwid();
        if (payloadObj.hwid !== hwid) {
            return { ok: false, status: evaluateLocalLicense(), error: 'Esta licencia offline fue emitida para otra computadora (HWID distinto).' };
        }
        if (payloadObj.estado === 'SUSPENDIDA') {
            return { ok: false, status: evaluateLocalLicense(), error: 'La licencia contenida en este archivo está suspendida.' };
        }

        const nowRef = Math.max(Date.now(), typeof parsedFile.serverTime === 'number' ? parsedFile.serverTime : 0);
        writeStoredLicense(parsedFile.payload, parsedFile.signature, nowRef, nowRef);
        const status = evaluateLocalLicense(nowRef);
        return { ok: status.allowed, status, error: status.allowed ? undefined : status.message };
    } catch (err: any) {
        return {
            ok: false,
            status: evaluateLocalLicense(),
            error: err?.message || 'No se pudo leer el archivo de licencia.',
        };
    }
}
