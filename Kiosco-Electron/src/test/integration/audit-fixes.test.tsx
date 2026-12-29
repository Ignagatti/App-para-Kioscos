import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const { mockFire } = vi.hoisted(() => ({
    mockFire: vi.fn().mockResolvedValue({ isConfirmed: true }),
}));

vi.mock('sweetalert2', () => ({
    default: {
        fire: mockFire,
        isVisible: vi.fn(() => false),
        mixin: vi.fn(() => ({ fire: mockFire })),
        clickConfirm: vi.fn(),
        getInput: vi.fn(),
        showValidationMessage: vi.fn(),
    },
}));

vi.mock('sweetalert2-react-content', () => ({
    default: (swal: any) => swal,
}));

import Ventas from '../../components/Ventas';
import Caja from '../../components/Caja';
import Inventario from '../../components/Inventario';
import App from '../../App';

const mockSession = {
    id: 1,
    monto_inicial: 100,
    fecha_apertura: new Date().toISOString(),
};

const mockProduct = {
    id: 10,
    codigo_barras: '7790001',
    nombre: 'Coca Cola 1.5L',
    precio: 2500,
    precio_costo: 1500,
    stock: 20,
    categoria_id: 1,
    es_por_kilo: 0,
    precio_por_kilo: 0,
    categoria: 'Bebidas',
};

describe('Audit fixes regression tests', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (window.api.db.getClients as any).mockResolvedValue([]);
        (window.api.db.getProducts as any).mockResolvedValue([mockProduct]);
        (window.api.db.getCategories as any).mockResolvedValue([{ id: 1, nombre: 'Bebidas' }]);
        (window.api.db.getSuppliers as any).mockResolvedValue([]);
        (window.api.db.getSessionStatus as any).mockResolvedValue(mockSession);
        (window.api.db.getMovimientos as any).mockResolvedValue([]);
        (window.api.db.getCajaActual as any).mockResolvedValue({ efectivo: 100, otros: 0 });
        (window.api.db.searchProducts as any).mockResolvedValue([mockProduct]);
    });

    it('shows the client search when clicking "Fiado" from the main panel without a client', async () => {
        (window.api.db.getClients as any).mockResolvedValue([{ id: 5, nombre: 'Juana Pérez', telefono: '', saldo: 0 }]);

        render(<Ventas session={mockSession} />);
        const searchInput = screen.getByPlaceholderText(/Escaneá un código/i);
        fireEvent.change(searchInput, { target: { value: '7790001' } });
        fireEvent.keyDown(searchInput, { key: 'Enter' });
        await waitFor(() => screen.getByText('Coca Cola 1.5L'));

        expect(screen.queryByText('Buscar Cliente')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: /Fiado/i }));

        await waitFor(() => expect(screen.getByText('Buscar Cliente')).toBeTruthy());
        expect(window.api.db.createSale).not.toHaveBeenCalled();
    });

    it('prevents double-charging when clicking "Otros" twice rapidly', async () => {
        let resolveSale!: (v: any) => void;
        (window.api.db.createSale as any).mockImplementation(
            () => new Promise(resolve => { resolveSale = resolve; })
        );

        render(<Ventas session={mockSession} />);
        const searchInput = screen.getByPlaceholderText(/Escaneá un código/i);
        fireEvent.change(searchInput, { target: { value: '7790001' } });
        fireEvent.keyDown(searchInput, { key: 'Enter' });

        await waitFor(() => screen.getByText('Coca Cola 1.5L'));

        const otrosBtn = screen.getByRole('button', { name: /Otros/i });
        // Doble clic instantáneo antes de que resuelva la primera llamada IPC
        fireEvent.click(otrosBtn);
        fireEvent.click(otrosBtn);

        expect(window.api.db.createSale).toHaveBeenCalledTimes(1);

        resolveSale({ ventaId: 99 });
        await waitFor(() => {
            expect(screen.getByText(/El carrito está vacío/i)).toBeInTheDocument();
        });
    });

    it('preserves cart items in App when switching tabs (Ventas -> Inventario -> Ventas)', async () => {
        render(<App />);
        await waitFor(() => screen.getByPlaceholderText(/Escaneá un código/i));

        const searchInput = screen.getByPlaceholderText(/Escaneá un código/i);
        fireEvent.change(searchInput, { target: { value: '7790001' } });
        fireEvent.keyDown(searchInput, { key: 'Enter' });

        await waitFor(() => screen.getByText('Coca Cola 1.5L'));

        // Ir a Inventario y volver a Ventas
        fireEvent.click(screen.getByText(/Inventario \(/i));
        await waitFor(() => screen.getByPlaceholderText(/Buscar por nombre o código/i));

        fireEvent.click(screen.getByText(/Ventas \(/i));
        await waitFor(() => screen.getByText('Coca Cola 1.5L'));
        expect(screen.getByText('Coca Cola 1.5L')).toBeInTheDocument();
    });

    it('blocks cash withdrawal (SALIDA) exceeding available balance in Caja', async () => {
        render(<Caja session={mockSession} onSessionChange={vi.fn()} />);
        await waitFor(() => screen.getByText(/Caja Abierta/i));

        fireEvent.click(screen.getByRole('button', { name: /^Nuevo$/i }));
        await waitFor(() => screen.getByText(/Registrar Movimiento/i));

        const selects = screen.getAllByRole('combobox');
        fireEvent.change(selects[0], { target: { value: 'SALIDA' } });

        const catInput = screen.getByPlaceholderText(/Ej: Pago a proveedor/i);
        fireEvent.change(catInput, { target: { value: 'Retiro' } });

        const amountInputs = screen.getAllByRole('spinbutton');
        const movAmountInput = amountInputs[amountInputs.length - 1];
        fireEvent.change(movAmountInput, { target: { value: '99999' } });

        fireEvent.submit(movAmountInput.closest('form')!);

        await waitFor(() => {
            expect(mockFire).toHaveBeenCalledWith(
                expect.objectContaining({
                    title: 'Saldo insuficiente',
                    text: expect.stringContaining('99'),
                })
            );
        });
        expect(window.api.db.addMovimiento).not.toHaveBeenCalled();
    });

    it('shows a clear Spanish message when saving a duplicate barcode in Inventario', async () => {
        (window.api.db.saveProduct as any).mockRejectedValue(
            new Error('Ya existe un producto con el código de barras "7790001".')
        );

        render(<Inventario />);
        await waitFor(() => screen.getByText('Coca Cola 1.5L'));

        fireEvent.click(screen.getByRole('button', { name: /Nuevo Producto/i }));
        await waitFor(() => screen.getByRole('heading', { name: /Nuevo Producto/i }));

        const modal = screen.getByRole('heading', { name: /Nuevo Producto/i }).closest('div')!;
        const textInputs = modal.querySelectorAll('input[type="text"]');
        fireEvent.change(textInputs[0], { target: { value: '7790001' } });
        fireEvent.change(textInputs[1], { target: { value: 'Otro Producto' } });

        const numInputs = modal.querySelectorAll('input[type="number"]');
        fireEvent.change(numInputs[0], { target: { value: '1000' } });
        fireEvent.change(numInputs[1], { target: { value: '500' } });
        fireEvent.change(numInputs[2], { target: { value: '5' } });

        fireEvent.submit(modal.querySelector('form')!);

        await waitFor(() => {
            expect(mockFire).toHaveBeenCalledWith(
                expect.objectContaining({
                    title: 'Error al guardar',
                    text: expect.stringContaining('7790001'),
                })
            );
        });
    });
});
