import React, { useState, useRef, useEffect } from 'react';
import { Search, ShoppingCart, Trash2, Banknote, CreditCard, User, AlertCircle, Layers } from 'lucide-react';
import Swal from 'sweetalert2';
import withReactContent from 'sweetalert2-react-content';
import type { Product, SessionStatus, Client, CartItem } from '../types/electron';
import { blockInvalidNumberKeys, sanitizePositiveNumber } from '../utils/numberInput';

const MySwal = withReactContent(Swal);

interface VentasProps {
    session: SessionStatus | null;
    quickPayKey?: string;
    cart?: CartItem[];
    setCart?: React.Dispatch<React.SetStateAction<CartItem[]>>;
    selectedClient?: number | null;
    setSelectedClient?: React.Dispatch<React.SetStateAction<number | null>>;
}

export default function Ventas({
    session,
    quickPayKey = 'F12',
    cart: controlledCart,
    setCart: setControlledCart,
    selectedClient: controlledClient,
    setSelectedClient: setControlledClient,
}: VentasProps) {
    const [internalCart, setInternalCart] = useState<CartItem[]>([]);
    const cart = controlledCart ?? internalCart;
    const setCart = setControlledCart ?? setInternalCart;
    const cartRef = useRef<CartItem[]>([]);
    cartRef.current = cart;

    const [internalSelectedClient, setInternalSelectedClient] = useState<number | null>(null);
    const selectedClient = controlledClient !== undefined ? controlledClient : internalSelectedClient;
    const setSelectedClient = setControlledClient ?? setInternalSelectedClient;

    const isSubmittingRef = useRef(false);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const [saleSearch, setSaleSearch] = useState('');
    const [clients, setClients] = useState<Client[]>([]);
    const saleInputRef = useRef<HTMLInputElement>(null);

    const [searchResults, setSearchResults] = useState<Product[]>([]);
    const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
    const [isSplitModalOpen, setIsSplitModalOpen] = useState(false);
    const [splitEfectivo, setSplitEfectivo] = useState('');
    const [splitOtros, setSplitOtros] = useState('');
    const [splitFiado, setSplitFiado] = useState('');
    const [isQuickClientOpen, setIsQuickClientOpen] = useState(false);
    const [quickClientName, setQuickClientName] = useState('');
    const splitEfInputRef = useRef<HTMLInputElement>(null);
    const [highlightedIndex, setHighlightedIndex] = useState(0);

    useEffect(() => {
        setHighlightedIndex(0);
    }, [searchResults]);


    useEffect(() => {
        loadClients();
        if (saleInputRef.current) saleInputRef.current.focus();
        
        const handleKeyDown = (e: KeyboardEvent) => {
            if (Swal.isVisible()) return;
            if (isPaymentModalOpen || isSplitModalOpen) return;

            if (e.key === quickPayKey && cart.length > 0 && session) {
                handleCompleteSale('EFECTIVO');
                return;
            }
            if (e.key === 'Escape') {
                setSearchResults([]);
                setSaleSearch('');
                saleInputRef.current?.focus();
                return;
            }
            // Doble Enter global para cobrar aunque el foco no esté en el input del escáner
            if (e.key === 'Enter' && cart.length > 0 && session) {
                const active = document.activeElement as HTMLElement | null;
                // Si el foco está en el input de búsqueda, lo maneja handleSaleSearch
                if (active === saleInputRef.current) return;
                // Si está escribiendo en otro input/textarea, no interferir
                if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;

                e.preventDefault();
                const now = Date.now();
                const timeDiff = now - lastEnterTime.current;
                if (timeDiff < 550) {
                    setIsPaymentModalOpen(true);
                    lastEnterTime.current = 0;
                } else {
                    lastEnterTime.current = now;
                    const Toast = MySwal.mixin({ toast: true, position: 'top-end', showConfirmButton: false, timer: 1000 });
                    Toast.fire({ icon: 'info', title: 'Presioná ENTER de nuevo para cobrar' });
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [cart, session, selectedClient, quickPayKey, isPaymentModalOpen, isSplitModalOpen]);

    // Búsqueda en tiempo real (debounce desde la primer letra)
    useEffect(() => {
        const delayDebounceFn = setTimeout(async () => {
            if (saleSearch.trim().length >= 1) {
                const results = await window.api.db.searchProducts(saleSearch.trim());
                setSearchResults(results);
            } else {
                setSearchResults([]);
            }
        }, 200);

        return () => clearTimeout(delayDebounceFn);
    }, [saleSearch]);

    const loadClients = async () => {
        const data = await window.api.db.getClients();
        setClients(data);
    };

    const lastEnterTime = useRef<number>(0);

    const buildItems = () => cart.map(item => ({
        id: item.id,
        codigo_barras: item.codigo_barras,
        nombre: item.nombre,
        precio: item.precio,
        precio_costo: item.precio_costo,
        cantidad: item.cantidad,
        subtotal: item.subtotal
    }));

    const finalizeSale = async (
        total: number,
        metodoPago: string,
        clientId: number | null,
        montoFiado: number = 0,
        pagos?: { efectivo?: number; otros?: number; fiado?: number }
    ) => {
        await window.api.db.createSale({
            total,
            paymentMethod: metodoPago,
            sessionId: session!.id,
            clientId,
            montoFiado,
            pagos,
            items: buildItems()
        });
        setCart([]);
        setSelectedClient(null);
        setIsPaymentModalOpen(false);
        setIsSplitModalOpen(false);
        loadClients();

        MySwal.fire({
            icon: 'success',
            title: 'Venta completada',
            background: 'var(--bg-card)',
            color: 'var(--text-primary)',
            timer: 1000,
            showConfirmButton: false
        });
        
        setTimeout(() => { if (saleInputRef.current) saleInputRef.current.focus(); }, 100);
    };

    const handleCompleteSale = async (metodoPago: string, clientIdOverride?: number | null) => {
        if (isSubmittingRef.current) return;
        if (!session) {
            MySwal.fire('Error', 'Debes abrir la caja primero.', 'error');
            return;
        }
        if (cartRef.current.length === 0) return;
        if (metodoPago === 'FIADO' && !selectedClient && !clientIdOverride) {
            // La búsqueda de cliente se dibuja dentro del modal de cobro: abrirlo también
            // si el botón Fiado se apretó desde el panel principal.
            setIsPaymentModalOpen(true);
            setIsClientSearchOpen(true);
            setTimeout(() => clientSearchRef.current?.focus(), 50);
            return;
        }

        isSubmittingRef.current = true;
        setIsSubmitting(true);
        const total = cartRef.current.reduce((acc, item) => acc + (item.subtotal || 0), 0);

        try {
            // Pago mixto: cliente seleccionado + método efectivo u otros
            if (selectedClient && (metodoPago === 'EFECTIVO' || metodoPago === 'OTROS')) {
                const { value: abonoStr, isConfirmed } = await MySwal.fire({
                    title: 'Pago con Cliente',
                    html: `<p style="margin-bottom:8px">Total: <strong style="font-size:1.2rem">$${total.toLocaleString()}</strong></p>
                           <p style="margin:0;opacity:0.75;font-size:0.9rem">¿Cuánto abona ahora? (0 = todo a fiado)</p>`,
                    input: 'number',
                    inputPlaceholder: `Máximo $${total.toLocaleString()}`,
                    showCancelButton: true,
                    confirmButtonText: 'Confirmar',
                    cancelButtonText: 'Cancelar',
                    confirmButtonColor: '#2d7a5f',
                    cancelButtonColor: '#3a3f3c',
                    background: 'var(--bg-card)',
                    color: 'var(--text-primary)',
                    inputAttributes: { min: '0', step: '0.01' },
                    didOpen: () => {
                        const inp = Swal.getInput();
                        if (inp) inp.addEventListener('keydown', blockInvalidNumberKeys);
                    },
                    inputValidator: (value) => {
                        if (value === '' || value === null) return 'Ingresá un monto (puede ser 0).';
                        const n = parseFloat(value);
                        if (isNaN(n) || n < 0) return 'Ingresá un número válido mayor o igual a 0.';
                        if (n > total) return `El monto no puede superar el total de $${total.toLocaleString()}.`;
                    }
                });

                if (!isConfirmed) return;

                const abono = parseFloat(abonoStr);
                const deuda = Math.round((total - abono) * 100) / 100;

                if (abono <= 0) {
                    await finalizeSale(total, 'FIADO', selectedClient);
                } else if (deuda <= 0) {
                    await finalizeSale(total, metodoPago, null);
                } else {
                    await finalizeSale(total, metodoPago, selectedClient, deuda);
                }
                return;
            }

            if (metodoPago === 'EFECTIVO') {
                const { isConfirmed } = await MySwal.fire({
                    title: 'Cobro en Efectivo',
                    html: `
                        <div style="font-size: 1.5rem; margin-bottom: 20px;">Total: <strong style="color: var(--success);">$${total.toLocaleString()}</strong></div>
                        <div style="margin-bottom: 10px; opacity: 0.8;">¿Con cuánto paga el cliente?</div>
                        <input id="paga-con" type="number" class="swal2-input" style="width: 80%; margin: 10px auto; text-align: center; font-size: 1.8rem; font-weight: 700; color: var(--text-primary); background: var(--bg-main); border: 1px solid var(--border);" placeholder="0">
                        <div id="vuelto-display" style="font-size: 2.2rem; font-weight: 800; color: var(--success); margin-top: 15px; min-height: 3.5rem;"></div>
                    `,
                    didOpen: () => {
                        const input = document.getElementById('paga-con') as HTMLInputElement;
                        const display = document.getElementById('vuelto-display');
                        input.focus();
                        
                        input.onkeydown = (e) => {
                            if (e.key === 'Enter') {
                                MySwal.clickConfirm();
                                return;
                            }
                            blockInvalidNumberKeys(e);
                        };

                        input.oninput = () => {
                            const val = parseFloat(input.value) || 0;
                            if (val >= total) {
                                display!.innerHTML = `<span style="font-size: 1rem; opacity: 0.7; display: block;">Vuelto:</span> $${(val - total).toLocaleString()}`;
                            } else {
                                display!.innerHTML = '';
                            }
                        };
                    },
                    preConfirm: () => {
                        const input = document.getElementById('paga-con') as HTMLInputElement;
                        const val = parseFloat(input.value);
                        if (isNaN(val) || val < total) {
                            Swal.showValidationMessage(`El monto debe ser al menos $${total.toLocaleString()}`);
                            return false;
                        }
                        return input.value;
                    },
                    showCancelButton: true,
                    confirmButtonText: 'Completar Venta',
                    cancelButtonText: 'Cancelar',
                    confirmButtonColor: '#358a5f',
                    background: 'var(--bg-card)',
                    color: 'var(--text-primary)',
                });

                if (!isConfirmed) return;
            }

            await finalizeSale(
                total,
                metodoPago,
                metodoPago === 'FIADO' ? (clientIdOverride ?? selectedClient) : null
            );
        } catch (error) {
            console.error("Error al completar venta:", error);
            MySwal.fire('Error', 'Hubo un error al procesar la venta.', 'error');
        } finally {
            isSubmittingRef.current = false;
            setIsSubmitting(false);
        }
    };

    const [isClientSearchOpen, setIsClientSearchOpen] = useState(false);
    const [clientSearch, setClientSearch] = useState('');
    const [highlightedClientIndex, setHighlightedClientIndex] = useState(0);
    const clientSearchRef = useRef<HTMLInputElement>(null);

    const filteredClientsForSearch = clients.filter(c => 
        (c.nombre || "").toLowerCase().includes(clientSearch.toLowerCase())
    );

    const openSplitPayment = () => {
        if (!session) {
            MySwal.fire('Error', 'Debes abrir la caja primero.', 'error');
            return;
        }
        if (cart.length === 0) return;
        const total = Math.round(cart.reduce((acc, item) => acc + (item.subtotal || 0), 0) * 100) / 100;
        setIsPaymentModalOpen(false);
        setSplitEfectivo('');
        setSplitOtros(String(total));
        setSplitFiado('');
        setIsQuickClientOpen(false);
        setQuickClientName('');
        setIsSplitModalOpen(true);
        setTimeout(() => splitEfInputRef.current?.focus(), 60);
    };

    const handleSplitEfectivoChange = (val: string) => {
        setSplitEfectivo(val);
        const total = Math.round(cart.reduce((acc, item) => acc + (item.subtotal || 0), 0) * 100) / 100;
        const ef = parseFloat(val) || 0;
        const fi = parseFloat(splitFiado) || 0;
        const restoOtros = Math.max(0, Math.round((total - ef - fi) * 100) / 100);
        setSplitOtros(restoOtros > 0 ? String(restoOtros) : '0');
    };

    const setSplitRemainderTo = (target: 'efectivo' | 'otros' | 'fiado') => {
        const total = Math.round(cart.reduce((acc, item) => acc + (item.subtotal || 0), 0) * 100) / 100;
        const ef = target === 'efectivo' ? 0 : (parseFloat(splitEfectivo) || 0);
        const ot = target === 'otros' ? 0 : (parseFloat(splitOtros) || 0);
        const fi = target === 'fiado' ? 0 : (parseFloat(splitFiado) || 0);
        const resto = Math.max(0, Math.round((total - ef - ot - fi) * 100) / 100);
        if (target === 'efectivo') setSplitEfectivo(String(resto));
        if (target === 'otros') setSplitOtros(String(resto));
        if (target === 'fiado') setSplitFiado(String(resto));
    };

    const handleSplitSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSubmittingRef.current || !session || cartRef.current.length === 0) return;
        const total = Math.round(cartRef.current.reduce((acc, item) => acc + (item.subtotal || 0), 0) * 100) / 100;
        const efIngresado = Math.max(0, parseFloat(splitEfectivo) || 0);
        const otIngresado = Math.max(0, parseFloat(splitOtros) || 0);
        const fiIngresado = Math.max(0, parseFloat(splitFiado) || 0);

        if (fiIngresado > 0 && !selectedClient) {
            MySwal.fire('Falta cliente', 'Seleccioná un cliente para anotar la parte fiada.', 'warning');
            return;
        }

        const suma = Math.round((efIngresado + otIngresado + fiIngresado) * 100) / 100;
        if (suma < total) {
            MySwal.fire('Monto insuficiente', `Faltan $${(total - suma).toLocaleString()} para cubrir el total.`, 'warning');
            return;
        }
        if (otIngresado + fiIngresado > total) {
            MySwal.fire('Atención', 'La suma de Otros + Fiado no puede superar el total.', 'warning');
            return;
        }

        // Si entregó efectivo de más, el excedente es vuelto en efectivo
        const vuelto = Math.max(0, Math.round((suma - total) * 100) / 100);
        const efNeto = Math.max(0, Math.round((efIngresado - vuelto) * 100) / 100);

        isSubmittingRef.current = true;
        setIsSubmitting(true);
        try {
            await finalizeSale(
                total,
                'MIXTO',
                fiIngresado > 0 ? selectedClient : null,
                fiIngresado,
                { efectivo: efNeto, otros: otIngresado, fiado: fiIngresado }
            );
        } catch (error) {
            console.error('Error al completar pago combinado:', error);
            MySwal.fire('Error', 'Hubo un error al procesar el pago combinado.', 'error');
        } finally {
            isSubmittingRef.current = false;
            setIsSubmitting(false);
        }
    };

    // Modal hotkeys con protección de "rebote"
    const modalOpenedAt = useRef<number>(0);
    useEffect(() => {
        if (!isPaymentModalOpen) {
            modalOpenedAt.current = 0;
            setIsClientSearchOpen(false); // Cerrar búsqueda si se cierra modal
            setClientSearch('');
            // Cuando se cierra el modal, devolver foco al input
            setTimeout(() => {
                if (saleInputRef.current) saleInputRef.current.focus();
            }, 100);
            return;
        }
        
        // Cuando se abre el modal, quitar foco del input para que no se escriban números
        if (saleInputRef.current) saleInputRef.current.blur();
        
        modalOpenedAt.current = Date.now();

        const handleModalKeys = (e: KeyboardEvent) => {
            if (Swal.isVisible()) return;
            if (isClientSearchOpen) return; // Si está abierta la búsqueda de clientes, no procesar estas teclas

            // Ignorar teclas si el modal se abrió hace menos de 300ms
            if (Date.now() - modalOpenedAt.current < 300) return;

            if (e.key === '1' || e.key === 'Enter') {
                e.preventDefault();
                handleCompleteSale('EFECTIVO');
            } else if (e.key === '2') {
                e.preventDefault();
                handleCompleteSale('OTROS');
            } else if (e.key === '3') {
                e.preventDefault();
                setIsClientSearchOpen(true);
                setTimeout(() => clientSearchRef.current?.focus(), 50);
            } else if (e.key === '4') {
                e.preventDefault();
                openSplitPayment();
            } else if (e.key === 'Escape') {
                setIsPaymentModalOpen(false);
            }
        };

        window.addEventListener('keydown', handleModalKeys);
        return () => window.removeEventListener('keydown', handleModalKeys);
    }, [isPaymentModalOpen, isClientSearchOpen, cart, selectedClient, clients]);

    const handleClientSearchKeys = async (e: React.KeyboardEvent) => {
        e.stopPropagation(); // Evitar que el Enter llegue al manejador del modal
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlightedClientIndex(prev => Math.min(prev + 1, filteredClientsForSearch.length));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlightedClientIndex(prev => Math.max(prev - 1, 0));
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (filteredClientsForSearch.length > 0 && highlightedClientIndex < filteredClientsForSearch.length) {
                const client = filteredClientsForSearch[highlightedClientIndex];
                setSelectedClient(client.id);
                handleCompleteSale('FIADO', client.id);
            } else if (clientSearch.trim()) {
                // Crear cliente nuevo si no hay resultados o si se elige "Crear"
                const res = await window.api.db.addClient({ nombre: clientSearch.trim(), telefono: '' });
                setSelectedClient(res.id);
                await loadClients();
                handleCompleteSale('FIADO', res.id);
            }
        } else if (e.key === 'Escape') {
            setIsClientSearchOpen(false);
            setClientSearch('');
        }
    };

    const handleSaleSearch = async (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (searchResults.length > 0) {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                setHighlightedIndex(prev => Math.min(prev + 1, searchResults.length - 1));
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                setHighlightedIndex(prev => Math.max(prev - 1, 0));
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                const selected = searchResults[highlightedIndex];
                if (selected) {
                    await handleSelectResult(selected);
                }
                return;
            }
        }

        if (e.key === 'Enter') {
            const now = Date.now();
            
            if (saleSearch.trim()) {
                // Si hay texto, buscar producto y resetear tiempo de enter
                lastEnterTime.current = 0;
                const results = await window.api.db.searchProducts(saleSearch);
                if (results.length === 1) {
                    await processAddToCart(results[0]);
                    setSaleSearch('');
                    setSearchResults([]);
                } else if (results.length > 1) {
                    setSearchResults(results);
                }
            } else {
                // Si el input está vacío, chequear doble enter
                if (cart.length > 0 && session) {
                    const timeDiff = now - lastEnterTime.current;
                    if (timeDiff < 500) { // Doble clic rápido (500ms)
                        setIsPaymentModalOpen(true);
                        lastEnterTime.current = 0;
                    } else {
                        lastEnterTime.current = now;
                        const Toast = MySwal.mixin({ toast: true, position: 'top-end', showConfirmButton: false, timer: 1000 });
                        Toast.fire({ icon: 'info', title: 'Presioná ENTER de nuevo para cobrar' });
                    }
                }
            }
        }
    };

    const handleSelectResult = async (product: Product) => {
        await processAddToCart(product);
        setSaleSearch('');
        setSearchResults([]);
        if (saleInputRef.current) saleInputRef.current.focus();
    };

    // Avisa si la cantidad supera el stock, pero no bloquea (en un kiosco es común tener mercadería sin cargar).
    // Solo pregunta al cruzar el stock: si ya estaba por encima, ya fue confirmado antes.
    const faltaStock = (product: Product, cantidadActual: number, cantidadNueva: number): boolean => {
        if (product.id <= 0) return false; // venta manual sin producto
        const stock = product.stock || 0;
        return cantidadNueva > stock && cantidadActual <= stock;
    };

    const confirmarStock = async (product: Product): Promise<boolean> => {
        const quedan = parseFloat(Math.max(0, product.stock || 0).toFixed(3));
        const { isConfirmed } = await MySwal.fire({
            icon: 'warning',
            title: 'Stock insuficiente',
            text: `Stock insuficiente (quedan ${quedan}). ¿Vender igual?`,
            showCancelButton: true,
            confirmButtonText: 'Sí, vender igual',
            cancelButtonText: 'Cancelar',
            confirmButtonColor: '#2d7a5f',
            cancelButtonColor: '#3a3f3c',
            background: 'var(--bg-card)',
            color: 'var(--text-primary)'
        });
        return !!isConfirmed;
    };

    const processAddToCart = async (product: Product) => {
        if (product.es_por_kilo) {
            const { value: gramosStr } = await MySwal.fire({
                title: 'Venta por peso',
                input: 'number',
                inputLabel: `Ingresa los gramos de ${product.nombre}`,
                inputPlaceholder: 'Ej: 250',
                showCancelButton: true,
                confirmButtonColor: '#2d7a5f',
                cancelButtonColor: '#3a3f3c',
                background: 'var(--bg-card)',
                color: 'var(--text-primary)',
                inputAttributes: {
                    min: '1',
                    step: '1'
                },
                didOpen: () => {
                    const inp = Swal.getInput();
                    if (inp) inp.addEventListener('keydown', blockInvalidNumberKeys);
                }
            });

            if (gramosStr) {
                const gramos = parseFloat(gramosStr);
                if (gramos <= 0) return;
                const kilos = gramos / 1000;
                const enCarrito = cartRef.current.filter(i => i.id === product.id).reduce((acc, i) => acc + i.cantidad, 0);
                if (faltaStock(product, enCarrito, enCarrito + kilos) && !(await confirmarStock(product))) return;
                // El precio base para este item será el precio por kilo
                const precio = product.precio_por_kilo || product.precio || 0;
                const subtotal = kilos * precio;
                
                // Agregarlo como un item único en el carrito para no mezclar pesos
                setCart(prev => [...prev, { 
                    ...product, 
                    precio: precio, 
                    cantidad: kilos, 
                    subtotal: subtotal,
                    cartId: Date.now() + Math.random() // ID único para el Carrito (React key)
                }]);
            }
        } else {
            const enCarrito = cartRef.current.find(i => i.codigo_barras === product.codigo_barras && !i.es_por_kilo)?.cantidad || 0;
            if (faltaStock(product, enCarrito, enCarrito + 1) && !(await confirmarStock(product))) return;
            setCart(prev => {
                const existing = prev.find(item => item.codigo_barras === product.codigo_barras && !item.es_por_kilo);
                if (existing) {
                    return prev.map(item => 
                        item.codigo_barras === product.codigo_barras 
                            ? { ...item, cantidad: item.cantidad + 1, subtotal: (item.cantidad + 1) * (item.precio || 0) }
                            : item
                    );
                }
                return [...prev, { ...product, cantidad: 1, subtotal: product.precio || 0, cartId: Date.now() + Math.random() }];
            });
        }
    };

    const updateQuantity = async (cartId: number, delta: number) => {
        if (delta > 0) {
            const item = cartRef.current.find(i => (i.cartId || i.id) === cartId);
            if (item && !item.es_por_kilo && faltaStock(item, item.cantidad, item.cantidad + delta) && !(await confirmarStock(item))) return;
        }
        setCart(prev => prev.map(item => {
            if ((item.cartId || item.id) === cartId) {
                if (item.es_por_kilo) return item;
                const newQuantity = Math.max(1, item.cantidad + delta);
                return { ...item, cantidad: newQuantity, subtotal: newQuantity * (item.precio || 0) };
            }
            return item;
        }));
        saleInputRef.current?.focus();
    };

    const removeFromCart = (cartId: number) => {
        setCart(prev => prev.filter(item => (item.cartId || item.id) !== cartId));
        saleInputRef.current?.focus();
    };


    const totalCart = cart.reduce((acc, item) => acc + (item.subtotal || 0), 0);

    return (
        <div className="ventas-layout">
            <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', position: 'relative' }}>
                <div className="search-bar" style={{ marginBottom: '20px', position: 'relative' }}>
                    <Search style={{ position: 'absolute', left: '16px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} size={24} />
                    <input 
                        ref={saleInputRef}
                        type="text" 
                        placeholder="Escaneá un código o escribí el nombre... (Enter)" 
                        value={saleSearch}
                        onChange={(e) => setSaleSearch(e.target.value)}
                        onKeyDown={handleSaleSearch}
                        autoFocus
                        style={{ width: '100%', padding: '20px 20px 20px 55px', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '16px', color: 'var(--text-primary)', fontSize: '1.25rem', boxShadow: '0 2px 8px rgba(0, 0, 0, 0.15)', boxSizing: 'border-box' }}
                    />
                    {searchResults.length > 0 && (
                        <div style={{ position: 'absolute', top: '100%', left: 0, width: '100%', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '12px', marginTop: '10px', zIndex: 10, maxHeight: '300px', overflowY: 'auto', boxShadow: '0 10px 25px rgba(0,0,0,0.45)' }}>
                            {searchResults.map((p, idx) => (
                                <div 
                                    key={p.id} 
                                    onClick={() => handleSelectResult(p)}
                                    style={{ 
                                        padding: '15px 20px', 
                                        borderBottom: '1px solid var(--border)', 
                                        cursor: 'pointer', 
                                        display: 'flex', 
                                        justifyContent: 'space-between', 
                                        alignItems: 'center',
                                        backgroundColor: idx === highlightedIndex ? 'rgba(45, 122, 95, 0.16)' : 'transparent'
                                    }}
                                    onMouseOver={() => setHighlightedIndex(idx)}
                                >
                                    <div>
                                        <div style={{ fontWeight: 600 }}>{p.nombre} {p.es_por_kilo ? <span style={{fontSize: '0.75rem', color: 'var(--warning)'}}>(Peso)</span> : ''}</div>
                                        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{p.codigo_barras}</div>
                                    </div>
                                    <div style={{ fontWeight: 700, color: 'var(--success-light)' }}>
                                        ${(p.es_por_kilo ? (p.precio_por_kilo || p.precio) : p.precio || 0).toLocaleString()} {p.es_por_kilo ? '/kg' : ''}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
                
                <div className="data-table-container ventas-cart-panel" style={{ flex: 1, minHeight: '180px', overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
                    {cart.length === 0 ? (
                        <div style={{ padding: '60px', textAlign: 'center', color: 'var(--text-secondary)', margin: 'auto' }}>
                            <ShoppingCart size={80} style={{ marginBottom: '20px', opacity: 0.1, display: 'block', margin: '0 auto 20px' }} />
                            <p style={{ fontSize: '1.1rem' }}>El carrito está vacío.<br/>Empezá a escanear productos.</p>
                        </div>
                    ) : (
                        <table style={{ width: '100%' }}>
                            <thead>
                                <tr>
                                    <th>Producto</th>
                                    <th style={{ textAlign: 'center' }}>Cant.</th>
                                    <th style={{ textAlign: 'right' }}>Precio</th>
                                    <th style={{ textAlign: 'right' }}>Subtotal</th>
                                    <th style={{ width: '50px', textAlign: 'center' }}></th>
                                </tr>
                            </thead>
                            <tbody>
                                {cart.map(item => (
                                    <tr key={item.cartId || item.id}>
                                        <td>
                                            <div style={{ fontWeight: 600 }}>{item.nombre}</div>
                                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{item.codigo_barras}</div>
                                        </td>
                                        <td>
                                            {item.es_por_kilo ? (
                                                <div style={{ textAlign: 'center', fontWeight: 700 }}>
                                                    {parseFloat((item.cantidad * 1000).toFixed(2))}g
                                                </div>
                                            ) : (
                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                                                    <button className="btn" style={{ padding: '2px 8px', backgroundColor: 'var(--border)', color: 'var(--text-primary)' }} onClick={() => updateQuantity(item.cartId || item.id, -1)}>-</button>
                                                    <span style={{ fontWeight: 700, minWidth: '20px', textAlign: 'center' }}>{item.cantidad}</span>
                                                    <button className="btn" style={{ padding: '2px 8px', backgroundColor: 'var(--border)', color: 'var(--text-primary)' }} onClick={() => updateQuantity(item.cartId || item.id, 1)}>+</button>
                                                </div>
                                            )}
                                        </td>
                                        <td style={{ textAlign: 'right' }}>${(item.precio || 0).toLocaleString()} {item.es_por_kilo ? '/kg' : ''}</td>
                                        <td style={{ fontWeight: 700, color: 'var(--primary-light)', textAlign: 'right' }}>${(item.subtotal || 0).toLocaleString()}</td>
                                        <td style={{ textAlign: 'center' }}>
                                            <button className="btn" style={{ padding: '6px', color: 'var(--danger-light)', backgroundColor: 'transparent' }} onClick={() => removeFromCart(item.cartId || item.id)}>
                                                <Trash2 size={18} />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
            </div>

            <div className="ventas-sidebar">
                <div className="stat-card" style={{ backgroundColor: 'var(--primary)', border: '1px solid var(--border)', padding: '20px 24px', boxShadow: '0 6px 20px rgba(0,0,0,0.2)' }}>
                    <span className="label" style={{ color: 'rgba(255,255,255,0.75)', letterSpacing: '1px', fontWeight: 600 }}>TOTAL A PAGAR</span>
                    <span className="value" style={{ fontSize: 'clamp(2rem, 3.2vw, 3.2rem)', marginTop: '6px', color: 'white' }}>${(totalCart || 0).toLocaleString()}</span>
                </div>
                
                <div style={{ padding: '15px', backgroundColor: 'var(--bg-card)', borderRadius: '12px', border: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px', color: 'var(--text-secondary)' }}>
                        <User size={18} />
                        <span style={{ fontSize: '0.9rem', fontWeight: 600 }}>Cliente (Para Fiado)</span>
                    </div>
                    <select 
                        value={selectedClient || ''} 
                        onChange={(e) => {
                            setSelectedClient(e.target.value ? Number(e.target.value) : null);
                            saleInputRef.current?.focus();
                        }}
                        style={{ width: '100%', padding: '10px', backgroundColor: 'var(--bg-main)', color: 'var(--text-primary)', border: '1px solid var(--border)', borderRadius: '8px' }}
                    >
                        <option value="">Consumidor Final</option>
                        {clients.map(c => (
                            <option key={c.id} value={c.id}>{c.nombre}</option>
                        ))}
                    </select>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <button 
                        className="btn" 
                        onClick={() => handleCompleteSale('EFECTIVO')}
                        disabled={cart.length === 0 || !session || isSubmitting}
                        style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', padding: '15px', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-primary)', opacity: (cart.length === 0 || !session || isSubmitting) ? 0.5 : 1 }}
                    >
                        <Banknote size={24} color="var(--success-light)" />
                        <span>Efectivo</span>
                    </button>
                    <button 
                        className="btn" 
                        onClick={() => handleCompleteSale('OTROS')}
                        disabled={cart.length === 0 || !session || isSubmitting}
                        style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', padding: '15px', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-primary)', opacity: (cart.length === 0 || !session || isSubmitting) ? 0.5 : 1 }}
                    >
                        <CreditCard size={24} color="var(--accent)" />
                        <span>Otros</span>
                    </button>
                    <button 
                        className="btn" 
                        onClick={() => handleCompleteSale('FIADO')}
                        disabled={cart.length === 0 || !session || isSubmitting}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '15px', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-primary)', opacity: (cart.length === 0 || !session || isSubmitting) ? 0.5 : 1 }}
                    >
                        <User size={20} color="var(--warning)" />
                        <span>Fiado</span>
                    </button>
                    <button 
                        className="btn" 
                        onClick={openSplitPayment}
                        disabled={cart.length === 0 || !session || isSubmitting}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '15px', backgroundColor: 'var(--bg-card)', border: '1px solid var(--primary)', color: 'var(--primary-light)', opacity: (cart.length === 0 || !session || isSubmitting) ? 0.5 : 1 }}
                    >
                        <Layers size={20} color="var(--primary-light)" />
                        <span>Combinado</span>
                    </button>
                </div>

                {!session && (
                    <div style={{ color: 'var(--danger-light)', fontSize: '0.875rem', textAlign: 'center', display: 'flex', alignItems: 'center', gap: '6px', justifyContent: 'center', padding: '10px', backgroundColor: 'rgba(196, 77, 77, 0.12)', borderRadius: '8px' }}>
                        <AlertCircle size={16} />
                        Debés abrir caja para realizar ventas
                    </div>
                )}
            </div>

            {/* Modal de Cobro Pro */}
            {isPaymentModalOpen && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, backdropFilter: 'blur(5px)' }}>
                    <div className="payment-modal-card">
                        <h2 style={{ marginTop: 0, marginBottom: '10px', textAlign: 'center', fontSize: '1.2rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '2px' }}>Confirmar Cobro</h2>
                        <div className="payment-modal-total">
                            ${totalCart.toLocaleString()}
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <button 
                                onClick={() => handleCompleteSale('EFECTIVO')}
                                disabled={cart.length === 0 || isSubmitting}
                                className="payment-btn payment-btn-efectivo"
                            >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                                    <div style={{ backgroundColor: 'var(--success)', padding: '10px', borderRadius: '12px', color: 'white' }}><Banknote size={24} /></div>
                                    <span style={{ fontSize: '1.2rem', fontWeight: 600 }}>Efectivo</span>
                                </div>
                                <span className="payment-badge">Presioná [1] o [Enter]</span>
                            </button>

                            <button 
                                onClick={() => handleCompleteSale('OTROS')}
                                disabled={cart.length === 0 || isSubmitting}
                                className="payment-btn payment-btn-otros"
                            >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                                    <div style={{ backgroundColor: 'var(--accent)', padding: '10px', borderRadius: '12px', color: 'white' }}><CreditCard size={24} /></div>
                                    <span style={{ fontSize: '1.2rem', fontWeight: 600 }}>Otros (Débito/QR)</span>
                                </div>
                                <span className="payment-badge">Presioná [2]</span>
                            </button>

                            <button 
                                onClick={() => handleCompleteSale('FIADO')}
                                disabled={cart.length === 0 || isSubmitting}
                                className={selectedClient ? "payment-btn payment-btn-fiado" : "payment-btn payment-btn-fiado-inactive"}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                                    <div style={{ backgroundColor: selectedClient ? 'var(--warning)' : '#525754', padding: '10px', borderRadius: '12px', color: 'white' }}><User size={24} /></div>
                                    <span style={{ fontSize: '1.2rem', fontWeight: 600 }}>Anotar Fiado</span>
                                </div>
                                <span className="payment-badge">Presioná [3]</span>
                            </button>

                            <button 
                                onClick={openSplitPayment}
                                disabled={cart.length === 0 || isSubmitting}
                                className="payment-btn"
                                style={{ border: '1px solid var(--primary)', backgroundColor: 'rgba(45, 122, 95, 0.12)' }}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                                    <div style={{ backgroundColor: 'var(--primary)', padding: '10px', borderRadius: '12px', color: 'white' }}><Layers size={24} /></div>
                                    <span style={{ fontSize: '1.2rem', fontWeight: 600 }}>Pago Combinado</span>
                                </div>
                                <span className="payment-badge">Presioná [4]</span>
                            </button>
                        </div>

                        <button 
                            onClick={() => setIsPaymentModalOpen(false)}
                            style={{ width: '100%', marginTop: '25px', padding: '12px', backgroundColor: 'transparent', border: '1px solid var(--border)', borderRadius: '12px', color: 'var(--text-secondary)', cursor: 'pointer' }}
                        >
                            Cancelar (Esc)
                        </button>

                        {/* Sub-Modal de Búsqueda de Clientes */}
                        {isClientSearchOpen && (
                            <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'var(--bg-card)', borderRadius: '24px', padding: '30px', display: 'flex', flexDirection: 'column', zIndex: 1100 }}>
                                <h3 style={{ marginTop: 0, marginBottom: '20px' }}>Buscar Cliente</h3>
                                <input 
                                    ref={clientSearchRef}
                                    type="text" 
                                    placeholder="Nombre del cliente..." 
                                    value={clientSearch}
                                    onChange={e => {
                                        setClientSearch(e.target.value);
                                        setHighlightedClientIndex(0);
                                    }}
                                    onKeyDown={handleClientSearchKeys}
                                    style={{ width: '100%', padding: '15px', backgroundColor: 'var(--bg-main)', border: '1px solid var(--primary)', borderRadius: '12px', color: 'var(--text-primary)', fontSize: '1.1rem', marginBottom: '15px' }}
                                />
                                
                                <div style={{ flex: 1, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: '12px' }}>
                                    {filteredClientsForSearch.map((c, idx) => (
                                        <div 
                                            key={c.id} 
                                            style={{ 
                                                padding: '12px 20px', 
                                                backgroundColor: idx === highlightedClientIndex ? 'rgba(45, 122, 95, 0.18)' : 'transparent',
                                                borderBottom: '1px solid var(--border)',
                                                cursor: 'pointer'
                                            }}
                                            onClick={() => {
                                                setSelectedClient(c.id);
                                                handleCompleteSale('FIADO', c.id);
                                            }}
                                        >
                                            <div style={{ fontWeight: 600 }}>{c.nombre}</div>
                                            <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Saldo: ${(c.saldo || 0).toLocaleString()}</div>
                                        </div>
                                    ))}
                                    
                                    {clientSearch.trim() && (
                                        <div 
                                            style={{ 
                                                padding: '12px 20px', 
                                                backgroundColor: highlightedClientIndex === filteredClientsForSearch.length ? 'rgba(53, 138, 95, 0.14)' : 'transparent',
                                                borderTop: filteredClientsForSearch.length > 0 ? '1px dashed var(--border)' : 'none',
                                                cursor: 'pointer',
                                                textAlign: 'center'
                                            }}
                                            onClick={async () => {
                                                const res = await window.api.db.addClient({ nombre: clientSearch.trim(), telefono: '' });
                                                setSelectedClient(res.id);
                                                await loadClients();
                                                handleCompleteSale('FIADO', res.id);
                                            }}
                                        >
                                            <div style={{ color: 'var(--success)', fontWeight: 600 }}>
                                                {filteredClientsForSearch.length > 0 ? '¿No está en la lista?' : 'No existe:'} 
                                                <span style={{ color: 'var(--text-primary)' }}> "{clientSearch}"</span>
                                            </div>
                                            <div style={{ fontSize: '0.8rem', opacity: 0.8 }}>Presioná [Enter] para crear y cobrar</div>
                                        </div>
                                    )}
                                </div>
                                <div style={{ marginTop: '15px', fontSize: '0.85rem', color: 'var(--text-secondary)', textAlign: 'center' }}>
                                    [↑↓] Navegar • [Enter] Seleccionar • [Esc] Volver
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
            {/* Modal de Pago Combinado (2 o más métodos: Efectivo, Otros, Fiado) */}
            {isSplitModalOpen && (() => {
                const total = Math.round(totalCart * 100) / 100;
                const ef = Math.max(0, parseFloat(splitEfectivo) || 0);
                const ot = Math.max(0, parseFloat(splitOtros) || 0);
                const fi = Math.max(0, parseFloat(splitFiado) || 0);
                const suma = Math.round((ef + ot + fi) * 100) / 100;
                const diff = Math.round((suma - total) * 100) / 100;
                const needsClient = fi > 0 && !selectedClient;
                const miniBtnStyle: React.CSSProperties = {
                    fontSize: '0.72rem',
                    padding: '2px 8px',
                    borderRadius: '6px',
                    border: '1px solid var(--border)',
                    backgroundColor: 'var(--bg-main)',
                    color: 'var(--primary-light)',
                    cursor: 'pointer',
                    fontWeight: 600,
                };

                return (
                    <div
                        onClick={() => setIsSplitModalOpen(false)}
                        onKeyDown={(e) => { if (e.key === 'Escape') setIsSplitModalOpen(false); }}
                        style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1050, backdropFilter: 'blur(5px)' }}
                    >
                        <div onClick={e => e.stopPropagation()} className="payment-modal-card" style={{ width: 'min(460px, 92vw)' }}>
                            <h2 style={{ marginTop: 0, marginBottom: '6px', textAlign: 'center', fontSize: '1.15rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '1.5px' }}>
                                Pago Combinado
                            </h2>
                            <div className="payment-modal-total" style={{ marginBottom: '16px' }}>
                                ${total.toLocaleString()}
                            </div>

                            <form onSubmit={handleSplitSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                <div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
                                        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.86rem', color: 'var(--success-light)', fontWeight: 600 }}>
                                            <Banknote size={16} /> Efectivo ($)
                                        </label>
                                        <button type="button" style={miniBtnStyle} onClick={() => setSplitRemainderTo('efectivo')}>Resto acá</button>
                                    </div>
                                    <input
                                        ref={splitEfInputRef}
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        placeholder="0"
                                        value={splitEfectivo}
                                        onKeyDown={blockInvalidNumberKeys}
                                        onChange={e => handleSplitEfectivoChange(sanitizePositiveNumber(e.target.value))}
                                        style={{ width: '100%', padding: '11px 13px', backgroundColor: 'var(--bg-main)', border: '1px solid var(--border)', borderRadius: '10px', color: 'var(--text-primary)', fontSize: '1.15rem', fontWeight: 700, boxSizing: 'border-box' }}
                                    />
                                </div>

                                <div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
                                        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.86rem', color: 'var(--accent)', fontWeight: 600 }}>
                                            <CreditCard size={16} /> Otros — QR / Tarjeta ($)
                                        </label>
                                        <button type="button" style={miniBtnStyle} onClick={() => setSplitRemainderTo('otros')}>Resto acá</button>
                                    </div>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        placeholder="0"
                                        value={splitOtros}
                                        onKeyDown={blockInvalidNumberKeys}
                                        onChange={e => setSplitOtros(sanitizePositiveNumber(e.target.value))}
                                        style={{ width: '100%', padding: '11px 13px', backgroundColor: 'var(--bg-main)', border: '1px solid var(--border)', borderRadius: '10px', color: 'var(--text-primary)', fontSize: '1.15rem', fontWeight: 700, boxSizing: 'border-box' }}
                                    />
                                </div>

                                <div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
                                        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.86rem', color: 'var(--warning)', fontWeight: 600 }}>
                                            <User size={16} /> Fiado (Cuenta Corriente) ($)
                                        </label>
                                        <button type="button" style={miniBtnStyle} onClick={() => { setSplitOtros('0'); setSplitRemainderTo('fiado'); }}>Resto a fiado</button>
                                    </div>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        placeholder="0"
                                        value={splitFiado}
                                        onKeyDown={blockInvalidNumberKeys}
                                        onChange={e => {
                                            const clean = sanitizePositiveNumber(e.target.value);
                                            setSplitFiado(clean);
                                            const fiVal = parseFloat(clean) || 0;
                                            const efVal = parseFloat(splitEfectivo) || 0;
                                            const restoOt = Math.max(0, Math.round((total - efVal - fiVal) * 100) / 100);
                                            setSplitOtros(String(restoOt));
                                        }}
                                        style={{ width: '100%', padding: '11px 13px', backgroundColor: 'var(--bg-main)', border: '1px solid var(--border)', borderRadius: '10px', color: 'var(--text-primary)', fontSize: '1.15rem', fontWeight: 700, boxSizing: 'border-box' }}
                                    />
                                    {fi > 0 && (
                                        <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                                <select
                                                    value={selectedClient || ''}
                                                    onChange={e => setSelectedClient(e.target.value ? Number(e.target.value) : null)}
                                                    style={{
                                                        flex: 1,
                                                        padding: '10px 12px',
                                                        backgroundColor: 'var(--bg-main)',
                                                        color: 'var(--text-primary)',
                                                        border: `1px solid ${needsClient ? 'var(--danger)' : 'var(--warning)'}`,
                                                        borderRadius: '8px',
                                                        fontSize: '0.92rem',
                                                    }}
                                                >
                                                    <option value="">-- Elegí el cliente para el fiado * --</option>
                                                    {clients.map(c => (
                                                        <option key={c.id} value={c.id}>{c.nombre} (Saldo: ${(c.saldo || 0).toLocaleString()})</option>
                                                    ))}
                                                </select>
                                                <button
                                                    type="button"
                                                    onClick={() => setIsQuickClientOpen(v => !v)}
                                                    style={{
                                                        padding: '10px 12px',
                                                        borderRadius: '8px',
                                                        border: '1px solid var(--primary)',
                                                        backgroundColor: 'rgba(45, 122, 95, 0.16)',
                                                        color: 'var(--primary-light)',
                                                        fontWeight: 700,
                                                        fontSize: '0.84rem',
                                                        cursor: 'pointer',
                                                        whiteSpace: 'nowrap',
                                                    }}
                                                >
                                                    + Nuevo
                                                </button>
                                            </div>
                                            {isQuickClientOpen && (
                                                <div style={{ display: 'flex', gap: '6px' }}>
                                                    <input
                                                        type="text"
                                                        placeholder="Nombre del nuevo cliente..."
                                                        value={quickClientName}
                                                        onChange={e => setQuickClientName(e.target.value)}
                                                        onKeyDown={async (e) => {
                                                            if (e.key === 'Enter') {
                                                                e.preventDefault();
                                                                const nom = quickClientName.trim();
                                                                if (!nom) return;
                                                                const res = await window.api.db.addClient({ nombre: nom, telefono: '' });
                                                                await loadClients();
                                                                setSelectedClient(res.id);
                                                                setQuickClientName('');
                                                                setIsQuickClientOpen(false);
                                                            }
                                                        }}
                                                        style={{
                                                            flex: 1,
                                                            padding: '9px 11px',
                                                            backgroundColor: 'var(--bg-main)',
                                                            color: 'var(--text-primary)',
                                                            border: '1px solid var(--primary)',
                                                            borderRadius: '8px',
                                                            fontSize: '0.9rem',
                                                        }}
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={async () => {
                                                            const nom = quickClientName.trim();
                                                            if (!nom) return;
                                                            const res = await window.api.db.addClient({ nombre: nom, telefono: '' });
                                                            await loadClients();
                                                            setSelectedClient(res.id);
                                                            setQuickClientName('');
                                                            setIsQuickClientOpen(false);
                                                        }}
                                                        className="btn btn-primary"
                                                        style={{ padding: '9px 14px', fontSize: '0.85rem', borderRadius: '8px' }}
                                                    >
                                                        Crear
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>

                                <div style={{
                                    padding: '10px 14px',
                                    borderRadius: '10px',
                                    backgroundColor: (diff < 0 || needsClient) ? 'rgba(196, 77, 77, 0.12)' : 'rgba(53, 138, 95, 0.14)',
                                    border: `1px solid ${(diff < 0 || needsClient) ? 'var(--danger)' : 'var(--success)'}`,
                                    color: (diff < 0 || needsClient) ? 'var(--danger-light)' : 'var(--success-light)',
                                    textAlign: 'center',
                                    fontWeight: 700,
                                    fontSize: '0.92rem',
                                }}>
                                    {needsClient
                                        ? 'Elegí un cliente para anotar la parte fiada'
                                        : diff < 0
                                            ? `Faltan $${Math.abs(diff).toLocaleString()} para completar`
                                            : diff > 0
                                                ? `Vuelto en efectivo: $${diff.toLocaleString()}`
                                                : '✓ Total exacto cubierto'}
                                </div>

                                <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
                                    <button
                                        type="button"
                                        onClick={() => setIsSplitModalOpen(false)}
                                        style={{ flex: 1, padding: '12px', backgroundColor: 'transparent', border: '1px solid var(--border)', borderRadius: '12px', color: 'var(--text-secondary)', cursor: 'pointer' }}
                                    >
                                        Cancelar (Esc)
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={diff < 0 || (ot + fi > total) || needsClient || isSubmitting}
                                        className="btn btn-primary"
                                        style={{ flex: 1.5, padding: '12px', borderRadius: '12px', fontSize: '1rem', fontWeight: 700, opacity: (diff < 0 || (ot + fi > total) || needsClient || isSubmitting) ? 0.5 : 1 }}
                                    >
                                        {isSubmitting ? 'Procesando...' : 'Confirmar Cobro'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                );
            })()}
        </div>
    );
}
