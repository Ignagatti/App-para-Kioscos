import type React from 'react';

const BLOCKED_KEYS = new Set(['-', '+', 'e', 'E']);

/**
 * Evita escribir signos negativos, positivos o notación científica ('e'/'E')
 * y letras en inputs numéricos (donde el navegador normalmente permite '-', '+', 'e', 'E').
 */
export function blockInvalidNumberKeys(e: React.KeyboardEvent<HTMLInputElement> | KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (BLOCKED_KEYS.has(e.key)) {
        e.preventDefault();
        return;
    }
    // Bloquear cualquier otra tecla de un solo carácter que no sea dígito ni separador decimal
    if (e.key.length === 1 && !/^[0-9.,]$/.test(e.key)) {
        e.preventDefault();
    }
}

/**
 * Limpia pegados o valores programáticos dejando solo números positivos (y un único punto decimal).
 */
export function sanitizePositiveNumber(raw: string): string {
    const normalized = raw.replace(/,/g, '.').replace(/[^0-9.]/g, '');
    const firstDot = normalized.indexOf('.');
    if (firstDot === -1) return normalized;
    return normalized.slice(0, firstDot + 1) + normalized.slice(firstDot + 1).replace(/\./g, '');
}
