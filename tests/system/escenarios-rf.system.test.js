// Pruebas de sistema / aceptación (C5): cada describe es un escenario derivado de un requisito
// funcional (RF) y recorre la API completa como lo haría la interfaz. Ver docs/codificacion-y-pruebas/pruebas/casos-aceptacion-y-trazabilidad.md.
jest.mock('../../server/services/backup-service', () => ({
  ejecutarBackup: jest.fn(),
  limpiarBackupsViejos: jest.fn(),
  listBackups: jest.fn(() => []),
  createBackup: jest.fn(),
}));

const request = require('supertest');
const { crearAppDePrueba, login } = require('../helpers/test-app');

const FX = { copPerUsd: 4000, vesPerUsd: 40 };
let app;
let db;
let api;

beforeEach(async () => {
  ({ app, db } = crearAppDePrueba());
  const token = await login(app, 'admin', 'admin123');
  const auth = (r) => r.set('Authorization', 'Bearer ' + token);
  api = {
    get: (url) => auth(request(app).get(url)),
    post: (url, body) => auth(request(app).post(url)).send(body),
    put: (url, body) => auth(request(app).put(url)).send(body),
    patch: (url, body) => auth(request(app).patch(url)).send(body),
    del: (url) => auth(request(app).delete(url)),
  };
});

afterEach(() => jest.restoreAllMocks());

describe('CA-01 (RF-09 Caja): abrir turno, registrar movimientos y cerrar con arqueo', () => {
  test('el cierre calcula el saldo esperado y la diferencia', async () => {
    const abierto = await api.post('/api/cashier/open', { opening_balance: 50000, notes: 'Caja principal' });
    await api.post('/api/cashier/movement', { type: 'income', concept: 'Base extra', amount: 10000 });
    await api.post('/api/cashier/movement', { type: 'expense', concept: 'Domicilio', amount: 5000 });

    const cierre = await api.post('/api/cashier/close/' + abierto.body.turn_id, { closing_balance: 54000 });

    expect(cierre.status).toBe(200);
    expect(cierre.body.expected).toBe(55000);
    expect(db.get('cash_turns').first().value()).toMatchObject({ status: 'closed', difference: -1000 });
  });

  test('rechaza abrir un segundo turno y movimientos inválidos', async () => {
    await api.post('/api/cashier/open', { opening_balance: 0, notes: 'Caja 1' });
    expect((await api.post('/api/cashier/open', { opening_balance: 0, notes: 'Caja 1' })).status).toBe(409);
    expect((await api.post('/api/cashier/movement', { type: 'robo', concept: 'x', amount: 1 })).status).toBe(400);
    expect((await api.post('/api/cashier/movement', { type: 'income', concept: 'x', amount: 0 })).status).toBe(400);
  });

  test('el informe X muestra el turno abierto y se puede anular un movimiento', async () => {
    await api.post('/api/cashier/open', { opening_balance: 20000, notes: 'Caja 1' });
    const mov = await api.post('/api/cashier/movement', { type: 'expense', concept: 'Papelería', amount: 3000 });
    const anulado = await api.post('/api/cashier/movement/' + mov.body.movement.id + '/annul', {});
    const x = await api.get('/api/cashier/report/x-current');

    expect(anulado.status).toBe(200);
    expect(x.body.type).toBe('X');
    expect(x.body.totals.expected_balance).toBe(20000);
    expect((await api.get('/api/cashier/current')).body.turn).not.toBeNull();
  });
});

describe('CA-02 (RF-05 Clientes): registrar, consultar y editar un cliente', () => {
  test('alta, búsqueda por nombre y edición del cupo de crédito', async () => {
    const alta = await api.post('/api/customers', { doc_number: '1090123', full_name: 'Ana Gómez', client_type: 'mayorista' });
    const id = alta.body.customer.id;
    const busqueda = await api.get('/api/customers?search=ana');
    const edicion = await api.put('/api/customers/' + id, { credit_limit: 300000, credit_days: 15 });
    const detalle = await api.get('/api/customers/' + id);

    expect(alta.status).toBe(201);
    expect(busqueda.body.customers.map((c) => c.full_name)).toContain('Ana Gómez');
    expect(edicion.body.customer.credit_limit).toBe(300000);
    expect(detalle.body.customer.client_type).toBe('mayorista');
  });

  test('no permite documentos duplicados ni cupos negativos', async () => {
    await api.post('/api/customers', { doc_number: '777', full_name: 'Uno' });
    expect((await api.post('/api/customers', { doc_number: '777', full_name: 'Dos' })).status).toBe(409);
    expect((await api.post('/api/customers', { doc_number: '888', full_name: 'Tres', credit_limit: -1 })).status).toBe(400);
    expect((await api.post('/api/customers', { full_name: 'Sin documento' })).status).toBe(400);
  });
});

describe('CA-03 (RF-03 Ventas + RF-04 Facturas): vender a crédito y consultar la factura', () => {
  test('una venta a crédito queda como cuenta por cobrar y aparece en facturas', async () => {
    await api.post('/api/cashier/open', { opening_balance: 0, notes: 'Caja 1' });
    const venta = await api.post('/api/sales', {
      customer_id: 1, is_credit: true, credit_days: 30, items: [{ product_id: 1, quantity: 1 }], fx_snapshot: FX,
    });
    const facturas = await api.get('/api/invoices');
    const detalle = await api.get('/api/invoices/' + venta.body.invoice.id);

    expect(venta.status).toBe(201);
    expect(venta.body.invoice.payment_method).toBe('credit');
    expect(db.get('accounts_receivable').size().value()).toBe(1);
    expect(facturas.body.invoices).toHaveLength(1);
    expect(detalle.body.lines).toHaveLength(1);
  });

  test('una venta con pagos divididos que no cuadran se rechaza', async () => {
    await api.post('/api/cashier/open', { opening_balance: 0, notes: 'Caja 1' });
    const venta = await api.post('/api/sales', {
      customer_id: 1, items: [{ product_id: 1, quantity: 1 }], fx_snapshot: FX,
      payment_splits: [{ method: 'cash', currency: 'COP', amount: 1000 }],
    });
    expect(venta.status).toBe(400);
    expect(venta.body.error).toMatch(/no cuadran/);
  });

  test('el admin puede anular una factura una sola vez', async () => {
    await api.post('/api/cashier/open', { opening_balance: 0, notes: 'Caja 1' });
    const venta = await api.post('/api/sales', { customer_id: 1, items: [{ product_id: 1, quantity: 1 }], fx_snapshot: FX });
    const id = venta.body.invoice.id;
    expect((await api.patch('/api/invoices/' + id + '/cancel')).status).toBe(200);
    expect((await api.patch('/api/invoices/' + id + '/cancel')).status).toBe(400);
  });
});

describe('CA-04 (RF-12 Configuración): el admin ajusta IVA y moneda', () => {
  test('guarda valores válidos y rechaza los inválidos', async () => {
    const ok = await api.put('/api/config', { iva_rate: '5', currency: 'USD' });
    const malaMoneda = await api.put('/api/config', { currency: 'EUR' });
    const config = await api.get('/api/config');

    expect(ok.status).toBe(200);
    expect(malaMoneda.status).toBe(400);
    expect(config.body.config).toMatchObject({ iva_rate: '5', currency: 'USD' });
  });
});

describe('CA-05 (RF-11 Usuarios): el admin gestiona usuarios', () => {
  test('lista, edita y desactiva un usuario, pero no al admin principal', async () => {
    const alta = await api.post('/api/users', { username: 'bodega', full_name: 'Bodega', password: 'bodega1', role: 'warehouse' });
    const id = alta.body.user_id;
    await api.put('/api/users/' + id, { full_name: 'Bodega Central' });
    const baja = await api.del('/api/users/' + id);
    const bajaAdmin = await api.del('/api/users/1');
    const lista = await api.get('/api/users');

    expect(baja.status).toBe(200);
    expect(bajaAdmin.status).toBe(400);
    expect(lista.body.users.find((u) => u.id === id).full_name).toBe('Bodega Central');
    expect((await api.put('/api/users/' + id, { role: 'root' })).status).toBe(400);
    expect((await api.get('/api/users/999')).status).toBe(404);
  });
});

describe('CA-06 (RF-02 Inventario): consultar, ajustar y retirar productos', () => {
  test('ajuste de stock, consulta, estadísticas y baja lógica', async () => {
    const ajuste = await api.patch('/api/products/1/stock', { quantity: -2, notes: 'Merma' });
    const negativo = await api.patch('/api/products/1/stock', { quantity: -10 });
    const detalle = await api.get('/api/products/1');
    const stats = await api.get('/api/products/stats');
    const marcas = await api.get('/api/products/brands');
    const siguiente = await api.get('/api/products/next-external-id');
    const baja = await api.del('/api/products/1');

    expect(ajuste.body.stock).toBe(3);
    expect(negativo.status).toBe(400);
    expect(detalle.body.product.sku).toBe('TECH-M280');
    expect(stats.status).toBe(200);
    expect(marcas.status).toBe(200);
    expect(siguiente.status).toBe(200);
    expect(baja.status).toBe(200);
    expect(db.get('products').find({ id: 1 }).value().active).toBe(0);
    expect((await api.get('/api/products/999')).status).toBe(404);
  });

  test('busca productos por texto y filtra los de stock bajo', async () => {
    await api.patch('/api/products/1/stock', { quantity: -4 });
    const porTexto = await api.get('/api/products?search=logi');
    const bajos = await api.get('/api/products?low_stock=true');
    expect(porTexto.body.total).toBe(1);
    expect(bajos.body.products.map((p) => p.id)).toEqual([1]);
  });
});
