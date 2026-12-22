import { BrowserWindow, dialog, shell } from 'electron';
import fs from 'fs';

function esc(val: unknown): string {
    return String(val ?? '').replace(/[&<>"']/g, (c) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    }[c] || c));
}

function money(n: number | undefined | null): string {
    return `$${Math.round(n || 0).toLocaleString('es-AR')}`;
}

function fmtQty(n: number | undefined | null, esPorKilo?: number): string {
    const v = n || 0;
    if (esPorKilo) return `${parseFloat(v.toFixed(3))} kg`;
    return `${Number.isInteger(v) ? v : v.toFixed(2)} uds`;
}

function formatDuration(start: string, end: string | null): string {
    if (!end) return 'En curso';
    const ms = new Date(end).getTime() - new Date(start).getTime();
    if (isNaN(ms) || ms < 0) return '-';
    const mins = Math.floor(ms / 60000);
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return hrs === 0 ? `${rem} min` : `${hrs}h ${rem}m`;
}

const BASE_CSS = `
  @page { size: A4; margin: 14mm 14mm 16mm 14mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
    color: #1a1f1d;
    font-size: 10.5px;
    line-height: 1.45;
    background: #ffffff;
  }
  .doc-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    border-bottom: 2.5px solid #236b52;
    padding-bottom: 10px;
    margin-bottom: 14px;
  }
  .brand { font-size: 19px; font-weight: 800; color: #236b52; letter-spacing: -0.3px; }
  .doc-title { font-size: 13px; font-weight: 700; color: #1a1f1d; margin-top: 2px; }
  .doc-meta { text-align: right; font-size: 9.5px; color: #525c58; }
  .doc-meta strong { color: #1a1f1d; }
  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 8px;
    margin-bottom: 14px;
  }
  .kpi {
    border: 1px solid #d5ddd9;
    border-radius: 6px;
    padding: 8px 10px;
    background: #f8faf9;
  }
  .kpi .k-label { font-size: 8.5px; text-transform: uppercase; letter-spacing: 0.5px; color: #5b6661; font-weight: 700; }
  .kpi .k-val { font-size: 14px; font-weight: 800; color: #1a1f1d; margin-top: 3px; }
  .kpi .k-sub { font-size: 8.5px; color: #5b6661; margin-top: 2px; }
  .green { color: #1f6e4a !important; }
  .red { color: #b53636 !important; }
  .amber { color: #9c6219 !important; }
  h3 {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.6px;
    color: #236b52;
    border-bottom: 1px solid #dce3df;
    padding-bottom: 4px;
    margin: 14px 0 8px;
    page-break-after: avoid;
  }
  .two-col {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
    margin-bottom: 10px;
  }
  .box {
    border: 1px solid #d5ddd9;
    border-radius: 6px;
    padding: 9px 11px;
  }
  .kv { display: flex; justify-content: space-between; padding: 3px 0; border-bottom: 1px dashed #e6ece9; font-size: 10px; }
  .kv:last-child { border-bottom: none; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  th {
    background: #eef3f0;
    color: #2b3632;
    font-weight: 700;
    font-size: 9px;
    text-transform: uppercase;
    letter-spacing: 0.4px;
    padding: 6px 7px;
    border: 1px solid #d5ddd9;
    text-align: left;
  }
  td {
    padding: 5.5px 7px;
    border: 1px solid #e2e8e5;
    font-size: 9.8px;
  }
  tbody tr:nth-child(even) td { background: #fafcfb; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .bold { font-weight: 700; }
  .empty { color: #6c7571; font-style: italic; padding: 8px 0; }
  .footer {
    margin-top: 18px;
    padding-top: 8px;
    border-top: 1px solid #d5ddd9;
    display: flex;
    justify-content: space-between;
    font-size: 8.5px;
    color: #6c7571;
  }
  .sig-row {
    margin-top: 24px;
    display: flex;
    justify-content: space-between;
    gap: 40px;
    page-break-inside: avoid;
  }
  .sig-line {
    flex: 1;
    border-top: 1px solid #8a9490;
    padding-top: 4px;
    text-align: center;
    font-size: 9px;
    color: #5b6661;
  }
`;

async function renderHtmlToPdf(html: string, defaultFilename: string): Promise<{ ok: boolean; canceled?: boolean; filePath?: string; error?: string }> {
    const saveRes = await dialog.showSaveDialog({
        title: 'Guardar Reporte en PDF',
        defaultPath: defaultFilename,
        filters: [{ name: 'Documento PDF', extensions: ['pdf'] }],
    });

    if (saveRes.canceled || !saveRes.filePath) {
        return { ok: false, canceled: true };
    }

    const pdfWin = new BrowserWindow({
        show: false,
        width: 900,
        height: 1200,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
        },
    });

    try {
        await pdfWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
        const pdfBuffer = await pdfWin.webContents.printToPDF({
            pageSize: 'A4',
            printBackground: true,
            preferCSSPageSize: true,
        });
        fs.writeFileSync(saveRes.filePath, pdfBuffer);
        shell.openPath(saveRes.filePath).catch(() => {});
        return { ok: true, filePath: saveRes.filePath };
    } catch (err: any) {
        return { ok: false, error: err?.message || 'Error al generar el PDF.' };
    } finally {
        if (!pdfWin.isDestroyed()) pdfWin.close();
    }
}

export async function exportSessionReportPdf(session: any, fullDetail: any) {
    const isAbierta = session.estado === 'ABIERTA' || !session.fecha_cierre;
    const esperadoEf = (session.monto_inicial || 0) + (session.ventas_efectivo || 0) + (session.entradas_efectivo || 0) - (session.salidas_efectivo || 0);
    const difEf = isAbierta ? 0 : Math.round((session.monto_final_efectivo || 0) - esperadoEf);
    const margenPct = (session.total_ventas || 0) > 0 ? Math.round(((session.ganancia || 0) / session.total_ventas) * 100) : 0;

    const fechaApertura = new Date(session.fecha_apertura);
    const fechaSlug = fechaApertura.toISOString().slice(0, 10);
    const emitido = new Date().toLocaleString('es-AR');

    const productosRows = (fullDetail?.productos || []).map((p: any) => {
        const margen = p.subtotal_total > 0 ? Math.round((p.ganancia_total / p.subtotal_total) * 100) : 0;
        return `<tr>
            <td class="bold">${esc(p.nombre)}</td>
            <td>${esc(p.categoria || 'Varios')}</td>
            <td class="num">${esc(fmtQty(p.cantidad_total, p.es_por_kilo))}</td>
            <td class="num">${money(p.precio_unitario)}</td>
            <td class="num">${money(p.costo_total)}</td>
            <td class="num bold">${money(p.subtotal_total)}</td>
            <td class="num green bold">${money(p.ganancia_total)} (${margen}%)</td>
        </tr>`;
    }).join('');

    const movRows = (fullDetail?.movimientos || []).map((m: any) => `<tr>
        <td>${esc(new Date(m.fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }))} hs</td>
        <td class="bold ${m.tipo === 'ENTRADA' ? 'green' : 'red'}">${esc(m.tipo)}</td>
        <td>${esc(m.metodo_pago || 'EFECTIVO')}</td>
        <td>${esc(m.categoria)}</td>
        <td>${esc(m.descripcion || '-')}</td>
        <td class="num bold ${m.tipo === 'ENTRADA' ? 'green' : 'red'}">${m.tipo === 'ENTRADA' ? '+' : '-'}${money(m.monto)}</td>
    </tr>`).join('');

    const html = `<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8" /><style>${BASE_CSS}</style></head>
<body>
  <div class="doc-header">
    <div>
      <div class="brand">KIOSCO GO</div>
      <div class="doc-title">Informe Formal de Cierre de Caja — Turno #${esc(session.id)}</div>
    </div>
    <div class="doc-meta">
      <div><strong>Estado:</strong> ${isAbierta ? 'CAJA EN CURSO' : 'CERRADA'}</div>
      <div><strong>Apertura:</strong> ${esc(fechaApertura.toLocaleString('es-AR'))}</div>
      <div><strong>Cierre:</strong> ${session.fecha_cierre ? esc(new Date(session.fecha_cierre).toLocaleString('es-AR')) : 'En curso'} (${esc(formatDuration(session.fecha_apertura, session.fecha_cierre))})</div>
      <div><strong>Emitido:</strong> ${esc(emitido)}</div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi">
      <div class="k-label">Total Facturado</div>
      <div class="k-val">${money(session.total_ventas)}</div>
      <div class="k-sub">${session.cantidad_ventas ?? 0} ventas · ${Math.round((session.unidades_vendidas || 0) * 100) / 100} ítems</div>
    </div>
    <div class="kpi">
      <div class="k-label">Ganancia Bruta</div>
      <div class="k-val green">${money(session.ganancia)}</div>
      <div class="k-sub">Margen promedio: ${margenPct}%</div>
    </div>
    <div class="kpi">
      <div class="k-label">Costo Mercadería</div>
      <div class="k-val">${money(session.costo_total)}</div>
      <div class="k-sub">Capital de reposición</div>
    </div>
    <div class="kpi">
      <div class="k-label">Diferencia Arqueo</div>
      <div class="k-val ${difEf === 0 ? '' : difEf > 0 ? 'green' : 'red'}">
        ${isAbierta ? 'En curso' : difEf === 0 ? 'Exacto ($0)' : difEf > 0 ? `+${money(difEf)}` : money(difEf)}
      </div>
      <div class="k-sub">${isAbierta ? `Esperado: ${money(esperadoEf)}` : difEf === 0 ? 'Sin desvíos de efectivo' : difEf > 0 ? 'Sobrante en caja' : 'Faltante en caja'}</div>
    </div>
  </div>

  <div class="two-col">
    <div class="box">
      <h3 style="margin-top:0">Desglose por Medio de Pago</h3>
      <div class="kv"><span>Ventas en Efectivo</span><strong class="green">${money(session.ventas_efectivo)}</strong></div>
      <div class="kv"><span>Ventas Otros (QR / Tarjeta)</span><strong class="amber">${money(session.ventas_otros)}</strong></div>
      <div class="kv"><span>Ventas Fiado (Cta. Cte.)</span><strong>${money(session.ventas_fiado)}</strong></div>
      <div class="kv"><span><strong>Total Ventas</strong></span><strong>${money(session.total_ventas)}</strong></div>
    </div>
    <div class="box">
      <h3 style="margin-top:0">Control de Arqueo de Efectivo</h3>
      <div class="kv"><span>Fondo Inicial de Caja</span><strong>${money(session.monto_inicial)}</strong></div>
      <div class="kv"><span>(+) Entradas Manuales Efectivo</span><strong class="green">+${money(session.entradas_efectivo)}</strong></div>
      <div class="kv"><span>(-) Salidas Manuales Efectivo</span><strong class="red">-${money(session.salidas_efectivo)}</strong></div>
      <div class="kv"><span>Efectivo Esperado en Caja</span><strong>${money(esperadoEf)}</strong></div>
      <div class="kv"><span>Efectivo Declarado al Cierre</span><strong>${isAbierta ? 'En curso' : money(session.monto_final_efectivo)}</strong></div>
      <div class="kv"><span>Otros Medios Declarados</span><strong>${isAbierta ? 'En curso' : money(session.monto_final_otros)}</strong></div>
    </div>
  </div>

  <h3>Detalle de Productos Vendidos (${(fullDetail?.productos || []).length})</h3>
  ${productosRows
        ? `<table>
            <thead>
              <tr>
                <th>Producto</th>
                <th>Categoría</th>
                <th class="num">Cantidad</th>
                <th class="num">Precio Prom.</th>
                <th class="num">Costo Total</th>
                <th class="num">Subtotal</th>
                <th class="num">Ganancia</th>
              </tr>
            </thead>
            <tbody>${productosRows}</tbody>
          </table>`
        : '<div class="empty">No se registraron productos vendidos en este turno.</div>'}

  <h3>Movimientos Manuales de Caja (${(fullDetail?.movimientos || []).length})</h3>
  ${movRows
        ? `<table>
            <thead>
              <tr>
                <th>Hora</th>
                <th>Tipo</th>
                <th>Medio</th>
                <th>Categoría</th>
                <th>Descripción</th>
                <th class="num">Monto</th>
              </tr>
            </thead>
            <tbody>${movRows}</tbody>
          </table>`
        : '<div class="empty">No hubo entradas ni salidas manuales de dinero en este turno.</div>'}

  <div class="sig-row">
    <div class="sig-line">Firma Responsable de Turno</div>
    <div class="sig-line">Firma Titular / Encargado</div>
  </div>

  <div class="footer">
    <span>Kiosco Go — Documento de control interno (no válido como factura fiscal)</span>
    <span>Turno #${esc(session.id)} · Emitido ${esc(emitido)}</span>
  </div>
</body>
</html>`;

    return await renderHtmlToPdf(html, `Cierre_Caja_Turno_${session.id}_${fechaSlug}.pdf`);
}

export async function exportStatsReportPdf(payload: {
    periodLabel: string;
    resumen: any;
    topProductos: any[];
    categorias: any[];
    metodoPago: any[];
    bajoStock: any[];
}) {
    const { periodLabel, resumen, topProductos, categorias, metodoPago, bajoStock } = payload;
    const ingresos = resumen?.ingresos ?? 0;
    const ganancia = resumen?.ganancia ?? 0;
    const costo = resumen?.costo_mercaderia ?? Math.max(0, ingresos - ganancia);
    const gastos = resumen?.gastos_salidas ?? 0;
    const neto = ganancia - gastos;
    const margen = ingresos > 0 ? Math.round((ganancia / ingresos) * 100) : 0;
    const emitido = new Date().toLocaleString('es-AR');
    const dateSlug = new Date().toISOString().slice(0, 10);

    const mpRows = (metodoPago || []).map((m: any) => {
        const pct = ingresos > 0 ? Math.round((m.monto_total / ingresos) * 100) : 0;
        return `<tr>
            <td class="bold">${esc(m.metodo_pago)}</td>
            <td class="num">${m.cantidad}</td>
            <td class="num bold">${money(m.monto_total)}</td>
            <td class="num">${pct}%</td>
        </tr>`;
    }).join('');

    const catRows = (categorias || []).map((c: any) => {
        const mrg = c.ingresos > 0 ? Math.round((c.ganancia / c.ingresos) * 100) : 0;
        return `<tr>
            <td class="bold">${esc(c.categoria)}</td>
            <td class="num">${Math.round((c.unidades || 0) * 100) / 100}</td>
            <td class="num bold">${money(c.ingresos)}</td>
            <td class="num green bold">${money(c.ganancia)} (${mrg}%)</td>
        </tr>`;
    }).join('');

    const topRows = (topProductos || []).slice(0, 15).map((p: any, idx: number) => {
        const mrg = p.ingresos_total > 0 ? Math.round((p.ganancia_total / p.ingresos_total) * 100) : 0;
        return `<tr>
            <td class="num">${idx + 1}</td>
            <td class="bold">${esc(p.nombre)}</td>
            <td class="num">${esc(fmtQty(p.cantidad_total, p.es_por_kilo))}</td>
            <td class="num bold">${money(p.ingresos_total)}</td>
            <td class="num green bold">${money(p.ganancia_total)} (${mrg}%)</td>
        </tr>`;
    }).join('');

    const stockRows = (bajoStock || []).slice(0, 20).map((p: any) => `<tr>
        <td class="bold">${esc(p.nombre)}</td>
        <td>${esc(p.categoria || 'Varios')}</td>
        <td class="num bold ${p.stock === 0 ? 'red' : 'amber'}">${esc(fmtQty(p.stock, p.es_por_kilo))}</td>
        <td class="num">${esc(fmtQty(p.vendidos_mes || 0, p.es_por_kilo))}</td>
        <td class="num">${money(p.precio_costo)}</td>
    </tr>`).join('');

    const html = `<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8" /><style>${BASE_CSS}</style></head>
<body>
  <div class="doc-header">
    <div>
      <div class="brand">KIOSCO GO</div>
      <div class="doc-title">Resumen Ejecutivo y Estadísticas — ${esc(periodLabel)}</div>
    </div>
    <div class="doc-meta">
      <div><strong>Período:</strong> ${esc(periodLabel)}</div>
      <div><strong>Días con ventas:</strong> ${resumen?.dias_activos ?? 0}</div>
      <div><strong>Emitido:</strong> ${esc(emitido)}</div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi">
      <div class="k-label">Facturación Total</div>
      <div class="k-val">${money(ingresos)}</div>
      <div class="k-sub">${resumen?.total_ventas ?? 0} tickets · Prom: ${money(resumen?.ticket_promedio)}</div>
    </div>
    <div class="kpi">
      <div class="k-label">Ganancia Bruta</div>
      <div class="k-val green">${money(ganancia)}</div>
      <div class="k-sub">Margen real: ${margen}%</div>
    </div>
    <div class="kpi">
      <div class="k-label">Gastos / Salidas</div>
      <div class="k-val red">${money(gastos)}</div>
      <div class="k-sub">Resultado neto: ${money(neto)}</div>
    </div>
    <div class="kpi">
      <div class="k-label">Capital en Stock</div>
      <div class="k-val">${money(resumen?.valor_inventario_venta)}</div>
      <div class="k-sub">Costo: ${money(resumen?.valor_inventario_costo)} · Fiados: ${money(resumen?.deuda_clientes_total)}</div>
    </div>
  </div>

  <div class="box" style="margin-bottom:12px">
    <div class="kv"><span>Costo de mercadería vendida (a reponer)</span><strong>${money(costo)}</strong></div>
    <div class="kv"><span>Ticket máximo registrado</span><strong>${money(resumen?.ticket_maximo)}</strong></div>
    <div class="kv"><span>Unidades totales vendidas</span><strong>${Math.round((resumen?.unidades_totales || 0) * 100) / 100}</strong></div>
    ${(resumen?.items_sin_costo ?? 0) > 0 ? `<div class="kv"><span class="amber">Aviso: productos vendidos sin costo cargado ($0)</span><strong class="amber">${resumen.items_sin_costo}</strong></div>` : ''}
  </div>

  <div class="two-col">
    <div>
      <h3>Desglose por Medio de Pago</h3>
      ${mpRows
        ? `<table><thead><tr><th>Medio</th><th class="num">Ops.</th><th class="num">Total</th><th class="num">%</th></tr></thead><tbody>${mpRows}</tbody></table>`
        : '<div class="empty">Sin operaciones en el período.</div>'}
    </div>
    <div>
      <h3>Rentabilidad por Categoría</h3>
      ${catRows
        ? `<table><thead><tr><th>Categoría</th><th class="num">Uds.</th><th class="num">Ingresos</th><th class="num">Ganancia</th></tr></thead><tbody>${catRows}</tbody></table>`
        : '<div class="empty">Sin datos por categoría.</div>'}
    </div>
  </div>

  <h3>Top 15 Productos Estrella</h3>
  ${topRows
        ? `<table><thead><tr><th class="num">#</th><th>Producto</th><th class="num">Cantidad</th><th class="num">Facturación</th><th class="num">Ganancia</th></tr></thead><tbody>${topRows}</tbody></table>`
        : '<div class="empty">Sin productos vendidos en el período.</div>'}

  <h3>Lista de Reposición Prioritaria (Stock ≤ 5)</h3>
  ${stockRows
        ? `<table><thead><tr><th>Producto</th><th>Categoría</th><th class="num">Stock Actual</th><th class="num">Ventas 30d</th><th class="num">Costo Unit.</th></tr></thead><tbody>${stockRows}</tbody></table>`
        : '<div class="empty">Todo el inventario tiene buen nivel de stock.</div>'}

  <div class="footer">
    <span>Kiosco Go — Reporte gerencial interno</span>
    <span>Período: ${esc(periodLabel)} · Emitido ${esc(emitido)}</span>
  </div>
</body>
</html>`;

    return await renderHtmlToPdf(html, `Estadisticas_KioscoGo_${dateSlug}.pdf`);
}
