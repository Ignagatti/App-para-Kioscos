import qrcode from 'qrcode-generator';
import jsQrSource from './vendor/jsqr.txt';

export interface Env {
    DB: D1Database;
    LICENSE_PRIVATE_KEY: string; // PKCS8 DER en base64 (solo en Cloudflare Secrets)
    ADMIN_SECRET: string;        // Contraseña maestra para /admin (solo en Cloudflare Secrets)
}

interface LicenseRow {
    id: number;
    codigo_activacion: string;
    nombre_kiosco: string;
    telefono: string;
    hwid: string | null;
    hostname: string | null;
    estado: 'PENDIENTE' | 'ACTIVA' | 'SUSPENDIDA';
    vence_el: string;
    ultima_verificacion: string | null;
    notas: string;
    creado_el: string;
}

const SECURITY_HEADERS: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

const PUBLIC_CORS: Record<string, string> = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
};

function json(data: unknown, status = 200, includePublicCors = false): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            ...SECURITY_HEADERS,
            ...(includePublicCors ? PUBLIC_CORS : {}),
        },
    });
}

function sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
}

function base64ToBytes(b64: string): Uint8Array {
    const bin = atob(b64.trim());
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
}

async function timingSafeEquals(a: string, b: string): Promise<boolean> {
    const enc = new TextEncoder();
    const hashA = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(a)));
    const hashB = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(b)));
    let diff = 0;
    for (let i = 0; i < hashA.length; i++) diff |= hashA[i] ^ hashB[i];
    return diff === 0 && a.length === b.length;
}

async function isAuthorized(req: Request, env: Env): Promise<boolean> {
    if (!env.ADMIN_SECRET) return false;
    const auth = req.headers.get('Authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!token) return false;
    return await timingSafeEquals(token, env.ADMIN_SECRET);
}

async function signPayload(payloadObj: Record<string, unknown>, privateKeyB64: string): Promise<{ payload: string; signature: string }> {
    const payload = JSON.stringify(payloadObj);
    const pkcs8 = base64ToBytes(privateKeyB64);
    const key = await crypto.subtle.importKey(
        'pkcs8',
        pkcs8,
        { name: 'Ed25519' },
        false,
        ['sign']
    );
    const data = new TextEncoder().encode(payload);
    const sigBuf = await crypto.subtle.sign('Ed25519', key, data);
    return {
        payload,
        signature: bytesToBase64(new Uint8Array(sigBuf)),
    };
}

function addDaysIso(baseDateStr: string | null, days: number): string {
    const now = new Date();
    let base = now;
    if (baseDateStr) {
        const parsed = new Date(`${baseDateStr}T23:59:59Z`);
        if (!isNaN(parsed.getTime()) && parsed > now) {
            base = parsed;
        }
    }
    const next = new Date(base.getTime() + days * 86400 * 1000);
    return next.toISOString().slice(0, 10);
}

function generateActivationCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const part = (len: number) => {
        const buf = new Uint8Array(len);
        crypto.getRandomValues(buf);
        return Array.from(buf, b => chars[b % chars.length]).join('');
    };
    return `KIOSCO-${part(4)}-${part(4)}`;
}

function generateQrSvg(text: string): string {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 6, margin: 4, scalable: true });
}

function isExpiredDate(venceEl: string): boolean {
    const expEnd = new Date(`${venceEl}T23:59:59-03:00`).getTime();
    return Date.now() > expEnd;
}

async function buildSignedToken(row: LicenseRow, env: Env) {
    const nowIso = new Date().toISOString();
    const payloadObj = {
        v: 1,
        licenseId: row.id,
        kiosco: row.nombre_kiosco,
        hwid: row.hwid,
        estado: row.estado,
        expiresAt: `${row.vence_el}T23:59:59-03:00`,
        venceEl: row.vence_el,
        issuedAt: nowIso,
    };
    const signed = await signPayload(payloadObj, env.LICENSE_PRIVATE_KEY);
    return {
        ok: true,
        status: row.estado === 'SUSPENDIDA' ? 'SUSPENDED' : isExpiredDate(row.vence_el) ? 'EXPIRED' : 'VALID',
        serverTime: Date.now(),
        license: signed,
    };
}

export default {
    async fetch(req: Request, env: Env): Promise<Response> {
        const url = new URL(req.url);
        const pathname = url.pathname;

        if (req.method === 'OPTIONS') {
            if (pathname.startsWith('/api/admin/')) {
                return new Response(null, { status: 204, headers: SECURITY_HEADERS });
            }
            return new Response(null, { status: 204, headers: { ...SECURITY_HEADERS, ...PUBLIC_CORS } });
        }

        // ── jsQR local (same-origin, sin CDN externo) ──
        if (req.method === 'GET' && pathname === '/vendor/jsqr.js') {
            return new Response(jsQrSource, {
                headers: {
                    'Content-Type': 'application/javascript; charset=utf-8',
                    'Cache-Control': 'public, max-age=86400',
                    ...SECURITY_HEADERS,
                },
            });
        }

        // ── Panel de Administración Web (móvil/PC) ──
        if (req.method === 'GET' && (pathname === '/' || pathname === '/admin')) {
            return new Response(ADMIN_HTML, {
                headers: {
                    'Content-Type': 'text/html; charset=utf-8',
                    'Cache-Control': 'public, max-age=300',
                    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'self';",
                    ...SECURITY_HEADERS,
                },
            });
        }

        // ── Salud ──
        if (req.method === 'GET' && pathname === '/api/health') {
            return json({ ok: true, serverTime: Date.now() }, 200, true);
        }

        // ── Activar PC (con código manual) ──
        if (req.method === 'POST' && pathname === '/api/activate') {
            try {
                const body = await req.json() as { codigo?: string; hwid?: string; hostname?: string };
                const codigo = (body.codigo || '').trim().toUpperCase();
                const hwid = (body.hwid || '').trim().toUpperCase();
                const hostname = (body.hostname || '').trim().slice(0, 80);

                if (!/^[A-Z0-9-]{6,32}$/.test(codigo) || !/^[A-F0-9]{16,64}$/.test(hwid)) {
                    await sleep(400);
                    return json({ ok: false, error: 'Formato de código o HWID inválido.' }, 400, true);
                }

                const row = await env.DB.prepare('SELECT * FROM licencias WHERE codigo_activacion = ?')
                    .bind(codigo)
                    .first<LicenseRow>();

                if (!row) {
                    await sleep(500);
                    return json({ ok: false, error: 'Código de activación inválido.' }, 404, true);
                }
                if (row.estado === 'SUSPENDIDA') {
                    return json({ ok: false, error: 'Esta licencia está suspendida.' }, 403, true);
                }
                if (row.hwid && row.hwid !== hwid) {
                    return json({ ok: false, error: 'Este código ya fue activado en otra computadora.' }, 409, true);
                }

                const existingHwid = await env.DB.prepare('SELECT id FROM licencias WHERE hwid = ? AND id != ?')
                    .bind(hwid, row.id)
                    .first<{ id: number }>();
                if (existingHwid) {
                    return json({ ok: false, error: 'Esta computadora ya está registrada con otra licencia.' }, 409, true);
                }

                const nowIso = new Date().toISOString();
                await env.DB.prepare(
                    "UPDATE licencias SET hwid = ?, hostname = ?, estado = 'ACTIVA', ultima_verificacion = ? WHERE id = ?"
                ).bind(hwid, hostname, nowIso, row.id).run();

                const updated: LicenseRow = {
                    ...row,
                    hwid,
                    hostname,
                    estado: 'ACTIVA',
                    ultima_verificacion: nowIso,
                };
                return json(await buildSignedToken(updated, env), 200, true);
            } catch {
                return json({ ok: false, error: 'Error al activar licencia.' }, 500, true);
            }
        }

        // ── Verificar / Renovar token firmado (silencioso desde la app) ──
        if (req.method === 'POST' && pathname === '/api/verify') {
            try {
                const body = await req.json() as { hwid?: string; hostname?: string };
                const hwid = (body.hwid || '').trim().toUpperCase();
                const hostname = (body.hostname || '').trim().slice(0, 80);

                if (!/^[A-F0-9]{16,64}$/.test(hwid)) {
                    return json({ ok: false, error: 'HWID inválido.' }, 400, true);
                }

                const row = await env.DB.prepare(
                    'SELECT id, nombre_kiosco, hwid, hostname, estado, vence_el, ultima_verificacion FROM licencias WHERE hwid = ?'
                )
                    .bind(hwid)
                    .first<LicenseRow>();

                if (!row) {
                    return json({ ok: false, status: 'UNACTIVATED', serverTime: Date.now(), error: 'Equipo no registrado.' }, 404, true);
                }

                // Optimización D1: solo escribir ultima_verificacion si pasaron >= 24hs
                const nowMs = Date.now();
                const lastCheckMs = row.ultima_verificacion ? new Date(row.ultima_verificacion).getTime() : 0;
                const needsWrite = !lastCheckMs || isNaN(lastCheckMs) || (nowMs - lastCheckMs) >= 24 * 60 * 60 * 1000 || (!row.hostname && Boolean(hostname));
                if (needsWrite) {
                    const nowIso = new Date(nowMs).toISOString();
                    await env.DB.prepare("UPDATE licencias SET ultima_verificacion = ?, hostname = COALESCE(NULLIF(?, ''), hostname) WHERE id = ?")
                        .bind(nowIso, hostname, row.id)
                        .run();
                }

                return json(await buildSignedToken(row, env), 200, true);
            } catch {
                return json({ ok: false, error: 'Error al verificar licencia.' }, 500, true);
            }
        }

        // ══════════════════════════════════════════════════════════════════════
        //  ADMIN API (Same-origin + Timing-safe ADMIN_SECRET + Anti-bruteforce)
        // ══════════════════════════════════════════════════════════════════════
        if (pathname.startsWith('/api/admin/')) {
            if (!(await isAuthorized(req, env))) {
                await sleep(600);
                return json({ ok: false, error: 'No autorizado.' }, 401);
            }

            if (req.method === 'GET' && pathname === '/api/admin/licenses') {
                const { results } = await env.DB.prepare('SELECT * FROM licencias ORDER BY id DESC').all<LicenseRow>();
                return json({ ok: true, licenses: results || [] });
            }

            if (req.method === 'POST' && pathname === '/api/admin/licenses') {
                const body = await req.json() as { nombre_kiosco?: string; telefono?: string; dias?: number; notas?: string; hwid?: string; hostname?: string };
                const nombre = (body.nombre_kiosco || '').trim().slice(0, 80);
                const telefono = (body.telefono || '').trim().slice(0, 30);
                const notas = (body.notas || '').trim().slice(0, 200);
                const hwidRaw = (body.hwid || '').trim().toUpperCase();
                const hostnameRaw = (body.hostname || '').trim().slice(0, 80);
                const dias = Math.max(1, Math.min(3650, Math.floor(Number(body.dias) || 30)));

                if (!nombre) return json({ ok: false, error: 'El nombre del kiosco es obligatorio.' }, 400);
                if (hwidRaw && !/^[A-F0-9]{16,64}$/.test(hwidRaw)) {
                    return json({ ok: false, error: 'El HWID ingresado no tiene un formato válido.' }, 400);
                }

                if (hwidRaw) {
                    const existing = await env.DB.prepare('SELECT id, nombre_kiosco FROM licencias WHERE hwid = ?')
                        .bind(hwidRaw)
                        .first<{ id: number; nombre_kiosco: string }>();
                    if (existing) {
                        return json({ ok: false, error: `Esta PC ya está registrada como "${existing.nombre_kiosco}".` }, 409);
                    }
                }

                const codigo = generateActivationCode();
                const venceEl = addDaysIso(null, dias);
                const estadoInicial = hwidRaw ? 'ACTIVA' : 'PENDIENTE';

                const res = await env.DB.prepare(
                    'INSERT INTO licencias (codigo_activacion, nombre_kiosco, telefono, hwid, hostname, estado, vence_el, notas) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
                ).bind(codigo, nombre, telefono, hwidRaw || null, hostnameRaw || null, estadoInicial, venceEl, notas).run();

                return json({
                    ok: true,
                    id: res.meta.last_row_id,
                    codigo_activacion: codigo,
                    vence_el: venceEl,
                    estado: estadoInicial,
                }, 201);
            }

            const renewMatch = pathname.match(/^\/api\/admin\/licenses\/(\d+)\/renew$/);
            if (req.method === 'POST' && renewMatch) {
                const id = Number(renewMatch[1]);
                const body = await req.json().catch(() => ({})) as { dias?: number };
                const dias = Math.max(1, Math.min(3650, Math.floor(Number(body.dias) || 30)));
                const row = await env.DB.prepare('SELECT * FROM licencias WHERE id = ?').bind(id).first<LicenseRow>();
                if (!row) return json({ ok: false, error: 'Licencia no encontrada.' }, 404);

                const nuevaFecha = addDaysIso(row.vence_el, dias);
                const nuevoEstado = row.hwid ? 'ACTIVA' : 'PENDIENTE';
                await env.DB.prepare('UPDATE licencias SET vence_el = ?, estado = ? WHERE id = ?')
                    .bind(nuevaFecha, nuevoEstado, id).run();

                return json({ ok: true, vence_el: nuevaFecha, estado: nuevoEstado });
            }

            const toggleMatch = pathname.match(/^\/api\/admin\/licenses\/(\d+)\/toggle$/);
            if (req.method === 'POST' && toggleMatch) {
                const id = Number(toggleMatch[1]);
                const row = await env.DB.prepare('SELECT * FROM licencias WHERE id = ?').bind(id).first<LicenseRow>();
                if (!row) return json({ ok: false, error: 'Licencia no encontrada.' }, 404);

                const nuevoEstado = row.estado === 'SUSPENDIDA' ? (row.hwid ? 'ACTIVA' : 'PENDIENTE') : 'SUSPENDIDA';
                await env.DB.prepare('UPDATE licencias SET estado = ? WHERE id = ?').bind(nuevoEstado, id).run();
                return json({ ok: true, estado: nuevoEstado });
            }

            const resetMatch = pathname.match(/^\/api\/admin\/licenses\/(\d+)\/reset-hwid$/);
            if (req.method === 'POST' && resetMatch) {
                const id = Number(resetMatch[1]);
                await env.DB.prepare("UPDATE licencias SET hwid = NULL, hostname = NULL, estado = 'PENDIENTE' WHERE id = ?")
                    .bind(id).run();
                return json({ ok: true });
            }

            const qrMatch = pathname.match(/^\/api\/admin\/licenses\/(\d+)\/qr$/);
            if (req.method === 'GET' && qrMatch) {
                const id = Number(qrMatch[1]);
                const row = await env.DB.prepare('SELECT codigo_activacion, nombre_kiosco FROM licencias WHERE id = ?').bind(id).first<{ codigo_activacion: string; nombre_kiosco: string }>();
                if (!row) return json({ ok: false, error: 'Licencia no encontrada.' }, 404);
                return json({
                    ok: true,
                    codigo: row.codigo_activacion,
                    nombre_kiosco: row.nombre_kiosco,
                    qrSvg: generateQrSvg(row.codigo_activacion),
                });
            }

            const offlineMatch = pathname.match(/^\/api\/admin\/licenses\/(\d+)\/offline-file$/);
            if (req.method === 'GET' && offlineMatch) {
                const id = Number(offlineMatch[1]);
                const row = await env.DB.prepare('SELECT * FROM licencias WHERE id = ?').bind(id).first<LicenseRow>();
                if (!row) return json({ ok: false, error: 'Licencia no encontrada.' }, 404);
                if (!row.hwid) {
                    return json({ ok: false, error: 'Esta licencia aún no tiene HWID vinculado. Escaneá el QR de la PC o activala primero.' }, 400);
                }
                const signed = await buildSignedToken(row, env);
                const slug = (row.nombre_kiosco || 'kiosco').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'kiosco';
                return json({
                    ok: true,
                    filename: `licencia_${slug}_${row.vence_el}.lic`,
                    content: JSON.stringify({
                        payload: signed.license.payload,
                        signature: signed.license.signature,
                        serverTime: signed.serverTime,
                    }, null, 2),
                });
            }

            const deleteMatch = pathname.match(/^\/api\/admin\/licenses\/(\d+)$/);
            if (req.method === 'DELETE' && deleteMatch) {
                const id = Number(deleteMatch[1]);
                await env.DB.prepare('DELETE FROM licencias WHERE id = ?').bind(id).run();
                return json({ ok: true });
            }
        }

        return json({ ok: false, error: 'Ruta no encontrada.' }, 404);
    },
};

const ADMIN_HTML = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0" />
  <meta name="robots" content="noindex, nofollow" />
  <title>Kiosco Go — Panel de Licencias</title>
  <style>
    :root { --bg:#101413; --card:#181e1c; --border:#29332f; --primary:#2d7a5f; --primary-l:#43a884; --danger:#c44d4d; --warn:#d48c35; --text:#eef2f0; --muted:#95a19b; }
    * { box-sizing: border-box; font-family: system-ui, -apple-system, BlinkMacSystemFont, sans-serif; -webkit-tap-highlight-color: transparent; }
    body { margin: 0; background: var(--bg); color: var(--text); padding: 14px; }
    .wrap { max-width: 920px; margin: 0 auto; }
    header { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 14px; }
    h1 { font-size: 1.25rem; margin: 0; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 16px; margin-bottom: 14px; }
    input, select, button { font-size: 16px; border-radius: 10px; border: 1px solid var(--border); padding: 11px 12px; min-height: 44px; }
    input, select { background: var(--bg); color: var(--text); width: 100%; }
    button { background: var(--primary); color: #fff; border: none; font-weight: 600; cursor: pointer; touch-action: manipulation; }
    button:active { opacity: 0.85; transform: scale(0.99); }
    button.sec { background: transparent; border: 1px solid var(--border); color: var(--text); }
    button.danger { background: rgba(196,77,77,.18); color: #f08080; border: 1px solid var(--danger); }
    button.danger-solid { background: var(--danger); color: #fff; }
    button.warn { background: rgba(212,140,53,.18); color: #f0b76a; border: 1px solid var(--warn); }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; }
    .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 14px; }
    .stat { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 12px; text-align: center; }
    .stat b { display: block; font-size: 1.35rem; margin-top: 2px; }
    .stat span { font-size: 0.75rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.5px; }
    .item { background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: 14px; margin-bottom: 10px; }
    .row { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
    .badge { padding: 4px 10px; border-radius: 99px; font-size: 0.72rem; font-weight: 700; }
    .b-ok { background: rgba(45,122,95,.22); color: var(--primary-l); }
    .b-warn { background: rgba(212,140,53,.22); color: #f0b76a; }
    .b-bad { background: rgba(196,77,77,.22); color: #f08080; }
    .code-wrap { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .code { font-family: monospace; background: #0a0c0b; padding: 5px 9px; border-radius: 6px; color: var(--primary-l); font-weight: 700; font-size: 0.92rem; }
    .copy-btn { min-height: 30px; padding: 4px 9px; font-size: 0.78rem; background: var(--card); border: 1px solid var(--border); color: var(--text); }
    .actions { display: grid; grid-template-columns: repeat(auto-fit, minmax(108px, 1fr)); gap: 7px; margin-top: 12px; }
    .actions button { min-height: 40px; padding: 8px 10px; font-size: 0.84rem; }
    .muted { color: var(--muted); font-size: 0.82rem; }
    .scan-cta { width: 100%; padding: 14px; font-size: 1.02rem; background: linear-gradient(135deg, #2d7a5f, #1f5c47); border-radius: 12px; margin-bottom: 14px; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 6px 20px rgba(45,122,95,0.28); }
    .modal-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.8); display: none; align-items: center; justify-content: center; padding: 16px; z-index: 1000; backdrop-filter: blur(4px); }
    .modal-overlay.open { display: flex; }
    .modal-card { background: var(--card); border: 1px solid var(--border); border-radius: 18px; padding: 22px; width: 100%; max-width: 420px; max-height: 92vh; overflow-y: auto; box-shadow: 0 24px 60px rgba(0,0,0,0.65); }
    .modal-card h3 { margin: 0 0 8px; font-size: 1.15rem; }
    .modal-btns { display: flex; gap: 10px; margin-top: 16px; }
    .modal-btns button { flex: 1; }
    .chips { display: flex; gap: 6px; flex-wrap: wrap; margin: 10px 0; }
    .chip { min-height: 34px; padding: 5px 11px; font-size: 0.82rem; background: var(--bg); border: 1px solid var(--border); color: var(--text); border-radius: 99px; }
    .video-wrap { position: relative; width: 100%; aspect-ratio: 1 / 1; background: #000; border-radius: 14px; overflow: hidden; margin: 12px 0; border: 2px solid var(--primary); }
    .video-wrap video { width: 100%; height: 100%; object-fit: cover; display: block; }
    .scan-frame { position: absolute; inset: 18%; border: 2px solid var(--primary-l); border-radius: 12px; box-shadow: 0 0 0 9999px rgba(0,0,0,0.42); pointer-events: none; }
    .qr-white { background: #fff; color: #111; border-radius: 14px; padding: 16px; text-align: center; margin: 12px 0; }
    .qr-white svg { width: 220px; height: 220px; max-width: 100%; display: block; margin: 0 auto; }
    .toast { position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%) translateY(90px); background: #1f2b27; color: #eef2f0; border: 1px solid var(--primary); padding: 12px 18px; border-radius: 12px; font-size: 0.9rem; font-weight: 600; box-shadow: 0 12px 30px rgba(0,0,0,0.5); z-index: 2000; transition: transform 0.25s ease, opacity 0.25s ease; opacity: 0; max-width: 92vw; text-align: center; }
    .toast.show { transform: translateX(-50%) translateY(0); opacity: 1; }
    .toast.err { background: #2c1a1a; border-color: var(--danger); color: #ffb3b3; }
    @media (max-width: 520px) {
      body { padding: 10px; }
      .card { padding: 13px; }
      .grid { grid-template-columns: 1fr; }
      .actions { grid-template-columns: 1fr 1fr; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>🔐 Kiosco Go — Licencias</h1>
      <button class="sec" id="logoutBtn" style="display:none;min-height:38px;padding:6px 12px;font-size:0.85rem" onclick="logout()">Salir</button>
    </header>

    <div id="loginBox" class="card">
      <p class="muted" style="margin-top:0">Ingresá tu clave maestra (ADMIN_SECRET):</p>
      <div class="grid" style="grid-template-columns: 1fr auto;">
        <input id="secretInput" type="password" autocomplete="current-password" placeholder="Clave maestra..." onkeydown="if(event.key==='Enter') login()" />
        <button onclick="login()">Entrar</button>
      </div>
      <div id="loginErr" style="color:#f08080;font-size:0.84rem;margin-top:8px;display:none"></div>
    </div>

    <div id="appBox" style="display:none">
      <button class="scan-cta" onclick="openScanner()">
        📷 Escanear QR de PC y Activar
      </button>

      <div class="stats">
        <div class="stat"><span>Activos</span><b id="stActivos" style="color:var(--primary-l)">0</b></div>
        <div class="stat"><span>Pendientes</span><b id="stPendientes" style="color:#f0b76a">0</b></div>
        <div class="stat"><span>Venc. / Susp.</span><b id="stInactivos" style="color:#f08080">0</b></div>
      </div>

      <div class="card">
        <h3 style="margin:0 0 12px;font-size:1rem">+ Nuevo Kiosco (Manual)</h3>
        <div class="grid">
          <input id="kNombre" maxlength="80" placeholder="Nombre del kiosco *" />
          <input id="kTel" maxlength="30" inputmode="tel" placeholder="WhatsApp / Teléfono" />
          <input id="kHwid" maxlength="64" placeholder="HWID de PC (opcional)" />
          <input id="kDias" type="number" min="1" max="3650" value="30" inputmode="numeric" placeholder="Días (ej: 30)" />
          <button onclick="createLicenseManual()">Generar Código</button>
        </div>
      </div>

      <div class="card">
        <div class="row" style="margin-bottom:10px">
          <h3 style="margin:0;font-size:1rem">Kioscos (<span id="count">0</span>)</h3>
          <button class="sec" style="min-height:36px;padding:6px 12px;font-size:0.84rem" onclick="loadLicenses()">Actualizar</button>
        </div>
        <input id="searchBox" placeholder="Buscar por nombre, teléfono o código..." oninput="renderList()" style="margin-bottom:12px" />
        <div id="list"></div>
      </div>
    </div>
  </div>

  <!-- Modal 1: Escáner de Cámara QR -->
  <div id="scanModal" class="modal-overlay" onclick="closeScanner()">
    <div class="modal-card" onclick="event.stopPropagation()">
      <h3>📷 Escanear QR de Kiosco Go</h3>
      <p class="muted" style="margin:0">Apuntá la cámara al código QR que aparece en la pantalla de la PC del kiosco.</p>
      <div class="video-wrap">
        <video id="scanVideo" playsinline muted></video>
        <div class="scan-frame"></div>
      </div>
      <canvas id="scanCanvas" style="display:none"></canvas>
      <div id="scanStatus" class="muted" style="text-align:center">Iniciando cámara trasera...</div>
      <div class="modal-btns">
        <button class="sec" onclick="closeScanner()">Cancelar</button>
      </div>
    </div>
  </div>

  <!-- Modal 2: Vincular PC Escaneada -->
  <div id="linkModal" class="modal-overlay" onclick="closeModal('linkModal')">
    <div class="modal-card" onclick="event.stopPropagation()">
      <h3>✅ PC Detectada — Vincular</h3>
      <div class="item" style="margin:10px 0 14px;padding:10px 12px">
        <div class="muted">Equipo: <strong id="linkHost" style="color:var(--text)">-</strong></div>
        <div class="muted" style="margin-top:4px;font-family:monospace;font-size:0.78rem">HWID: <span id="linkHwid" style="color:var(--primary-l)"></span></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:10px">
        <input id="linkNombre" maxlength="80" placeholder="Nombre del kiosco *" />
        <input id="linkTel" maxlength="30" inputmode="tel" placeholder="WhatsApp / Teléfono (opcional)" />
        <div>
          <div class="muted" style="margin-bottom:4px">Duración en días:</div>
          <input id="linkDias" type="number" min="1" max="3650" value="30" inputmode="numeric" />
          <div class="chips">
            <button type="button" class="chip" onclick="document.getElementById('linkDias').value=15">15 días</button>
            <button type="button" class="chip" onclick="document.getElementById('linkDias').value=30">30 días</button>
            <button type="button" class="chip" onclick="document.getElementById('linkDias').value=90">90 días</button>
            <button type="button" class="chip" onclick="document.getElementById('linkDias').value=365">1 año</button>
          </div>
        </div>
      </div>
      <div class="modal-btns">
        <button class="sec" onclick="closeModal('linkModal')">Cancelar</button>
        <button onclick="confirmLinkPc()">Activar PC</button>
      </div>
    </div>
  </div>

  <!-- Modal 3: Sumar Días Personalizados -->
  <div id="daysModal" class="modal-overlay" onclick="closeModal('daysModal')">
    <div class="modal-card" onclick="event.stopPropagation()">
      <h3 id="daysTitle">Sumar días</h3>
      <p class="muted" style="margin:0 0 10px">Elegí cuántos días querés agregar al vencimiento:</p>
      <input id="daysInput" type="number" min="1" max="3650" value="30" inputmode="numeric" />
      <div class="chips">
        <button type="button" class="chip" onclick="document.getElementById('daysInput').value=7">+7</button>
        <button type="button" class="chip" onclick="document.getElementById('daysInput').value=15">+15</button>
        <button type="button" class="chip" onclick="document.getElementById('daysInput').value=30">+30</button>
        <button type="button" class="chip" onclick="document.getElementById('daysInput').value=60">+60</button>
        <button type="button" class="chip" onclick="document.getElementById('daysInput').value=90">+90</button>
        <button type="button" class="chip" onclick="document.getElementById('daysInput').value=365">+365</button>
      </div>
      <div class="modal-btns">
        <button class="sec" onclick="closeModal('daysModal')">Cancelar</button>
        <button onclick="confirmAddDays()">Confirmar</button>
      </div>
    </div>
  </div>

  <!-- Modal 4: Confirmación Propia -->
  <div id="confirmModal" class="modal-overlay" onclick="closeModal('confirmModal')">
    <div class="modal-card" onclick="event.stopPropagation()">
      <h3 id="confirmTitle">Confirmar</h3>
      <p id="confirmMsg" class="muted" style="margin:0 0 8px;line-height:1.5"></p>
      <div class="modal-btns">
        <button class="sec" onclick="closeModal('confirmModal')">Cancelar</button>
        <button id="confirmOkBtn" class="danger-solid">Confirmar</button>
      </div>
    </div>
  </div>

  <!-- Modal 5: Ver Código / QR -->
  <div id="qrModal" class="modal-overlay" onclick="closeModal('qrModal')">
    <div class="modal-card" onclick="event.stopPropagation()">
      <h3 id="qrTitle" style="text-align:center">Código de Activación</h3>
      <div class="qr-white">
        <div id="qrBox"></div>
        <div id="qrCodeText" style="font-family:monospace;font-weight:800;font-size:1.1rem;letter-spacing:1px;margin-top:8px"></div>
      </div>
      <div class="modal-btns">
        <button class="sec" onclick="copyCurrentQrCode()">Copiar código</button>
        <button onclick="closeModal('qrModal')">Cerrar</button>
      </div>
    </div>
  </div>

  <div id="toast" class="toast"></div>

  <script src="/vendor/jsqr.js"></script>
  <script>
    let secret = sessionStorage.getItem('kp_admin_secret') || '';
    let allLicenses = [];
    let daysTargetId = null;
    let confirmAction = null;
    let scanStream = null;
    let scanRaf = null;
    let scannedPc = { hwid: '', hostname: '' };
    let toastTimer = null;

    if (secret) initApp();

    function showToast(msg, isErr) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.className = 'toast show' + (isErr ? ' err' : '');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { el.className = 'toast'; }, 2800);
    }

    function openModal(id) { document.getElementById(id).classList.add('open'); }
    function closeModal(id) { document.getElementById(id).classList.remove('open'); }

    function askConfirm(title, msg, btnLabel, isDanger, onOk) {
      document.getElementById('confirmTitle').textContent = title;
      document.getElementById('confirmMsg').textContent = msg;
      const okBtn = document.getElementById('confirmOkBtn');
      okBtn.textContent = btnLabel || 'Confirmar';
      okBtn.className = isDanger ? 'danger-solid' : '';
      confirmAction = onOk;
      okBtn.onclick = async () => {
        closeModal('confirmModal');
        if (confirmAction) await confirmAction();
      };
      openModal('confirmModal');
    }

    async function api(path, opts = {}) {
      const res = await fetch(path, {
        ...opts,
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + secret, ...(opts.headers || {}) }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error de servidor');
      return data;
    }

    async function login() {
      const errEl = document.getElementById('loginErr');
      errEl.style.display = 'none';
      secret = document.getElementById('secretInput').value.trim();
      if (!secret) return;
      try {
        await api('/api/admin/licenses');
        sessionStorage.setItem('kp_admin_secret', secret);
        initApp();
      } catch (e) {
        errEl.textContent = 'Clave incorrecta. Intentá nuevamente.';
        errEl.style.display = 'block';
        secret = '';
      }
    }

    function logout() {
      sessionStorage.removeItem('kp_admin_secret');
      location.reload();
    }

    function initApp() {
      document.getElementById('loginBox').style.display = 'none';
      document.getElementById('appBox').style.display = 'block';
      document.getElementById('logoutBtn').style.display = 'inline-block';
      loadLicenses();
    }

    async function loadLicenses() {
      try {
        const data = await api('/api/admin/licenses');
        allLicenses = data.licenses || [];
        renderList();
      } catch (e) {
        showToast(e.message || 'Error al cargar licencias', true);
      }
    }

    function renderList() {
      const q = (document.getElementById('searchBox')?.value || '').trim().toLowerCase();
      let activos = 0, pendientes = 0, inactivos = 0;
      for (const l of allLicenses) {
        const vencida = new Date(l.vence_el + 'T23:59:59-03:00').getTime() < Date.now();
        if (l.estado === 'SUSPENDIDA' || vencida) inactivos++;
        else if (l.estado === 'PENDIENTE') pendientes++;
        else activos++;
      }
      document.getElementById('stActivos').textContent = activos;
      document.getElementById('stPendientes').textContent = pendientes;
      document.getElementById('stInactivos').textContent = inactivos;

      const filtered = allLicenses.filter(l => {
        if (!q) return true;
        return (l.nombre_kiosco || '').toLowerCase().includes(q) ||
               (l.telefono || '').toLowerCase().includes(q) ||
               (l.codigo_activacion || '').toLowerCase().includes(q);
      });

      document.getElementById('count').textContent = filtered.length;
      const html = filtered.map(l => {
        const vencida = new Date(l.vence_el + 'T23:59:59-03:00').getTime() < Date.now();
        const badgeCls = l.estado === 'SUSPENDIDA' || vencida ? 'b-bad' : l.estado === 'PENDIENTE' ? 'b-warn' : 'b-ok';
        const badgeTxt = l.estado === 'SUSPENDIDA' ? 'SUSPENDIDA' : vencida ? 'VENCIDA' : l.estado;
        return '<div class="item">' +
          '<div class="row">' +
            '<div><strong>' + esc(l.nombre_kiosco) + '</strong> ' + (l.telefono ? '<span class="muted">(' + esc(l.telefono) + ')</span>' : '') + '</div>' +
            '<span class="badge ' + badgeCls + '">' + badgeTxt + '</span>' +
          '</div>' +
          '<div class="row" style="margin-top:8px">' +
            '<div class="code-wrap"><span class="code">' + esc(l.codigo_activacion) + '</span>' +
            '<button class="copy-btn" onclick="copyCode(\\'' + esc(l.codigo_activacion) + '\\', this)">Copiar</button>' +
            '<button class="copy-btn" onclick="showQr(' + l.id + ')">QR</button></div>' +
            '<div class="muted">Vence: <strong style="color:var(--text)">' + esc(l.vence_el) + '</strong></div>' +
          '</div>' +
          '<div class="muted" style="margin-top:6px">' +
            (l.hwid ? ('PC: ' + esc(l.hostname || '-') + ' · HWID: ' + esc(l.hwid.slice(0, 12)) + '…') : 'Sin activar todavía') +
            (l.ultima_verificacion ? (' · Últ. check: ' + new Date(l.ultima_verificacion).toLocaleString('es-AR')) : '') +
          '</div>' +
          '<div class="actions">' +
            '<button onclick="renew(' + l.id + ', 30)">+1 Mes</button>' +
            '<button class="sec" onclick="openDaysModal(' + l.id + ', \\'' + esc(l.nombre_kiosco) + '\\')">+ Días</button>' +
            (l.hwid ? '<button class="sec" onclick="downloadOffline(' + l.id + ')">Offline (.lic)</button>' : '') +
            '<button class="warn" onclick="toggle(' + l.id + ')">' + (l.estado === 'SUSPENDIDA' ? 'Reactivar' : 'Suspender') + '</button>' +
            '<button class="sec" onclick="resetHwid(' + l.id + ', \\'' + esc(l.nombre_kiosco) + '\\')">Cambiar PC</button>' +
            '<button class="danger" onclick="del(' + l.id + ', \\'' + esc(l.nombre_kiosco) + '\\')">Eliminar</button>' +
          '</div>' +
        '</div>';
      }).join('');
      document.getElementById('list').innerHTML = html || '<p class="muted">No hay kioscos que coincidan.</p>';
    }

    function copyCode(code, btn) {
      navigator.clipboard?.writeText(code).catch(() => {});
      if (btn) {
        const prev = btn.textContent;
        btn.textContent = '✓ Copiado';
        setTimeout(() => { btn.textContent = prev; }, 1400);
      }
      showToast('Código copiado: ' + code);
    }

    function copyCurrentQrCode() {
      const code = document.getElementById('qrCodeText').textContent;
      if (code) copyCode(code);
    }

    function esc(s) { return String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

    // ── Escáner de cámara QR para vincular PC ──
    async function openScanner() {
      openModal('scanModal');
      const statusEl = document.getElementById('scanStatus');
      statusEl.textContent = 'Iniciando cámara trasera...';
      try {
        scanStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 720 }, height: { ideal: 720 } },
          audio: false
        });
        const video = document.getElementById('scanVideo');
        video.srcObject = scanStream;
        await video.play();
        statusEl.textContent = 'Buscando código QR de Kiosco Go...';
        tickScan();
      } catch (e) {
        statusEl.textContent = 'No se pudo abrir la cámara. Revisá los permisos del navegador.';
        showToast('No se pudo acceder a la cámara', true);
      }
    }

    function tickScan() {
      const video = document.getElementById('scanVideo');
      const canvas = document.getElementById('scanCanvas');
      if (!scanStream) return;
      if (video.readyState === video.HAVE_ENOUGH_DATA && typeof window.jsQR === 'function') {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const found = window.jsQR(imgData.data, imgData.width, imgData.height, { inversionAttempts: 'dontInvert' });
        if (found && found.data) {
          const parsed = parsePcQr(found.data);
          if (parsed) {
            navigator.vibrate?.(80);
            closeScanner();
            openLinkModal(parsed.hwid, parsed.hostname);
            return;
          }
        }
      }
      scanRaf = requestAnimationFrame(tickScan);
    }

    function parsePcQr(raw) {
      const txt = String(raw || '').trim();
      if (txt.startsWith('KG1|')) {
        const parts = txt.split('|');
        const hwid = (parts[1] || '').trim().toUpperCase();
        const hostname = (parts[2] || '').trim();
        if (/^[A-F0-9]{16,64}$/.test(hwid)) return { hwid, hostname };
      }
      if (/^[A-Fa-f0-9]{16,64}$/.test(txt)) {
        return { hwid: txt.toUpperCase(), hostname: '' };
      }
      return null;
    }

    function closeScanner() {
      if (scanRaf) { cancelAnimationFrame(scanRaf); scanRaf = null; }
      if (scanStream) {
        scanStream.getTracks().forEach(t => t.stop());
        scanStream = null;
      }
      const video = document.getElementById('scanVideo');
      if (video) video.srcObject = null;
      closeModal('scanModal');
    }

    function openLinkModal(hwid, hostname) {
      scannedPc = { hwid, hostname };
      document.getElementById('linkHwid').textContent = hwid;
      document.getElementById('linkHost').textContent = hostname || 'PC del Kiosco';
      document.getElementById('linkNombre').value = '';
      document.getElementById('linkTel').value = '';
      document.getElementById('linkDias').value = '30';
      openModal('linkModal');
      setTimeout(() => document.getElementById('linkNombre').focus(), 80);
    }

    async function confirmLinkPc() {
      const nombre_kiosco = document.getElementById('linkNombre').value.trim();
      const telefono = document.getElementById('linkTel').value.trim();
      const dias = Math.max(1, Math.min(3650, parseInt(document.getElementById('linkDias').value, 10) || 30));
      if (!nombre_kiosco) return showToast('Ingresá el nombre del kiosco', true);
      try {
        const res = await api('/api/admin/licenses', {
          method: 'POST',
          body: JSON.stringify({ nombre_kiosco, telefono, dias, hwid: scannedPc.hwid, hostname: scannedPc.hostname })
        });
        closeModal('linkModal');
        showToast('✓ PC activada para ' + nombre_kiosco + ' (vence ' + res.vence_el + ')');
        await loadLicenses();
      } catch (e) {
        showToast(e.message || 'Error al vincular PC', true);
      }
    }

    async function createLicenseManual() {
      const nombre_kiosco = document.getElementById('kNombre').value.trim();
      const telefono = document.getElementById('kTel').value.trim();
      const hwid = document.getElementById('kHwid').value.trim().toUpperCase();
      const dias = Math.max(1, Math.min(3650, parseInt(document.getElementById('kDias').value, 10) || 30));
      if (!nombre_kiosco) return showToast('Ingresá el nombre del kiosco', true);
      try {
        const res = await api('/api/admin/licenses', { method: 'POST', body: JSON.stringify({ nombre_kiosco, telefono, dias, hwid: hwid || undefined }) });
        document.getElementById('kNombre').value = '';
        document.getElementById('kTel').value = '';
        document.getElementById('kHwid').value = '';
        navigator.clipboard?.writeText(res.codigo_activacion).catch(() => {});
        showToast((hwid ? 'PC vinculada · ' : 'Código creado: ') + res.codigo_activacion);
        await loadLicenses();
        if (res.id && !hwid) showQr(res.id);
      } catch (e) {
        showToast(e.message || 'Error al crear licencia', true);
      }
    }

    async function showQr(id) {
      try {
        const res = await api('/api/admin/licenses/' + id + '/qr');
        document.getElementById('qrTitle').textContent = res.nombre_kiosco || 'Kiosco Go';
        document.getElementById('qrBox').innerHTML = res.qrSvg;
        document.getElementById('qrCodeText').textContent = res.codigo;
        openModal('qrModal');
      } catch (e) {
        showToast(e.message || 'Error al generar QR', true);
      }
    }

    function openDaysModal(id, nombre) {
      daysTargetId = id;
      document.getElementById('daysTitle').textContent = 'Sumar días — ' + nombre;
      document.getElementById('daysInput').value = '30';
      openModal('daysModal');
      setTimeout(() => document.getElementById('daysInput').focus(), 80);
    }

    async function confirmAddDays() {
      const dias = parseInt(document.getElementById('daysInput').value, 10);
      if (!Number.isFinite(dias) || dias < 1 || dias > 3650) {
        return showToast('Ingresá un número entre 1 y 3650 días', true);
      }
      closeModal('daysModal');
      await renew(daysTargetId, dias);
    }

    async function renew(id, dias) {
      try {
        const res = await api('/api/admin/licenses/' + id + '/renew', { method: 'POST', body: JSON.stringify({ dias }) });
        showToast('✓ Renovado +' + dias + ' días (vence ' + res.vence_el + ')');
        loadLicenses();
      } catch (e) {
        showToast(e.message || 'Error al renovar', true);
      }
    }

    async function toggle(id) {
      try {
        const res = await api('/api/admin/licenses/' + id + '/toggle', { method: 'POST' });
        showToast('Estado actualizado: ' + res.estado);
        loadLicenses();
      } catch (e) {
        showToast(e.message || 'Error al cambiar estado', true);
      }
    }

    function resetHwid(id, nombre) {
      askConfirm(
        'Cambiar PC — ' + nombre,
        'Se desvinculará la computadora actual para que puedas activar esta licencia en una PC nueva.',
        'Desvincular PC',
        false,
        async () => {
          try {
            await api('/api/admin/licenses/' + id + '/reset-hwid', { method: 'POST' });
            showToast('PC desvinculada');
            loadLicenses();
          } catch (e) {
            showToast(e.message || 'Error al desvincular', true);
          }
        }
      );
    }

    async function downloadOffline(id) {
      try {
        const res = await api('/api/admin/licenses/' + id + '/offline-file');
        const blob = new Blob([res.content], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = res.filename || 'licencia_kioscogo.lic';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showToast('Archivo offline descargado');
      } catch (e) {
        showToast(e.message || 'No se pudo generar el archivo offline', true);
      }
    }

    function del(id, nombre) {
      askConfirm(
        'Eliminar licencia',
        '¿Seguro que querés eliminar la licencia de "' + nombre + '"? Podrás volver a vincular la PC escaneando su QR si fue por error.',
        'Sí, eliminar',
        true,
        async () => {
          try {
            await api('/api/admin/licenses/' + id, { method: 'DELETE' });
            showToast('Licencia eliminada');
            loadLicenses();
          } catch (e) {
            showToast(e.message || 'Error al eliminar', true);
          }
        }
      );
    }
  </script>
</body>
</html>`;
