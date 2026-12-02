// Pruebas de integración (C4). Estrategia BOTTOM-UP: los módulos de abajo (pricing.service,
// SafeFileSync) ya tienen pruebas unitarias; aquí se integran hacia arriba:
// middleware de auth → rutas (auth, products, cashier, sales) → BD.
//
// Dobles de prueba:
// - FAKE: BD lowdb en memoria (tests/helpers/test-app.js). Se comporta como la real, sin disco.
// - MOCK: backup-service reemplazado por jest.fn para verificar QUE se pidió un respaldo tras la venta.
// - STUB: el mismo respaldo forzado a fallar (respuesta enlatada) para probar que la venta no se pierde.
// - SPY: console.warn observado para confirmar que el fallo del respaldo queda registrado.
jest.mock('../../server/services/backup-service', () => ({
  ejecutarBackup: jest.fn(() => ({ ok: true })),
  limpiarBackupsViejos: jest.fn(),
  listBackups: jest.fn(() => []),
  createBackup: jest.fn(),
}));

const request = require('supertest');
const { ejecutarBackup } = require('../../server/services/backup-service');
const { crearAppDePrueba, login } = require('../helpers/test-app');

const FX = { copPerUsd: 4000, vesPerUsd: 40 };
let app;
let db;

beforeEach(() => {
  ({ app, db } = crearAppDePrueba());
  ejecutarBackup.mockClear();
});

afterEach(() => jest.restoreAllMocks());

async function abrirCaja(token) {
  return request(app)
    .post('/api/cashier/open')
    .set('Authorization', 'Bearer ' + token)
    .send({ opening_balance: 0, notes: 'Caja 1' });
}

function vender(token, cantidad) {
  return request(app)
    .post('/api/sales')
    .set('Authorization', 'Bearer ' + token)
    .send({ customer_id: 1, items: [{ product_id: 1, quantity: cantidad }], fx_snapshot: FX });
}

describe('autenticación + rutas protegidas', () => {
  test('login con credenciales válidas devuelve un token JWT', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'admin123' });
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
  });

  test('login con contraseña incorrecta responde 401', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'mala' });
    expect(res.status).toBe(401);
  });

  test('una ruta protegida sin token responde 401', async () => {
    const res = await request(app).get('/api/products');
    expect(res.status).toBe(401);
  });

  test('un vendedor no puede crear productos (403 por rol)', async () => {
    const token = await login(app, 'vendedor', 'vendedor123');
    const res = await request(app)
      .post('/api/products')
      .set('Authorization', 'Bearer ' + token)
      .send({ brand: 'X', model: 'Y', sku: 'X-Y', sale_price: 100 });
    expect(res.status).toBe(403);
  });

  test('el admin crea un producto y aparece en el listado', async () => {
    const token = await login(app, 'admin', 'admin123');
    const creado = await request(app)
      .post('/api/products')
      .set('Authorization', 'Bearer ' + token)
      .send({ brand: 'GENERICA', model: 'HDMI 2M', sku: 'TECH-HDMI2', sale_price: 8000, stock: 10 });
    const lista = await request(app).get('/api/products').set('Authorization', 'Bearer ' + token);
    expect(creado.status).toBe(201);
    expect(lista.body.products.map((p) => p.sku)).toContain('TECH-HDMI2');
  });
});

describe('ajustes de inventario (kardex)', () => {
  test('editar el stock de un producto deja el ajuste en el kardex (defecto DEF-04)', async () => {
    const token = await login(app, 'admin', 'admin123');

    await request(app).put('/api/products/1').set('Authorization', 'Bearer ' + token).send({ stock: 8 });

    const mov = db.get('stock_movements').first().value();
    expect(mov).toMatchObject({ type: 'adjustment', before_stock: 5, after_stock: 8, quantity: 3 });
  });
});

describe('flujo de venta: caja → venta → inventario → respaldo', () => {
  test('una venta de contado descuenta stock, crea la factura y pide un respaldo (mock)', async () => {
    const token = await login(app, 'admin', 'admin123');
    await abrirCaja(token);

    const res = await vender(token, 2);

    expect(res.status).toBe(201);
    expect(res.body.invoice_number).toBe('POS-000001');
    expect(db.get('products').find({ id: 1 }).value().stock).toBe(3);
    expect(ejecutarBackup).toHaveBeenCalledWith(expect.anything(), 'sale');
  });

  test('el kardex registra el stock anterior real de la venta (defecto DEF-04)', async () => {
    const token = await login(app, 'admin', 'admin123');
    await abrirCaja(token);

    await vender(token, 2);

    const mov = db.get('stock_movements').first().value();
    expect(mov).toMatchObject({ before_stock: 5, after_stock: 3, quantity: -2 });
  });

  test('no se puede vender sin abrir caja (409)', async () => {
    const token = await login(app, 'admin', 'admin123');
    const res = await vender(token, 1);
    expect(res.status).toBe(409);
    expect(db.get('invoices').size().value()).toBe(0);
  });

  test('vender más que el stock disponible responde 400 y no toca el inventario', async () => {
    const token = await login(app, 'admin', 'admin123');
    await abrirCaja(token);
    const res = await vender(token, 6);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Stock insuficiente/);
    expect(db.get('products').find({ id: 1 }).value().stock).toBe(5);
  });

  test('si el respaldo falla (stub) la venta igual se guarda y el fallo queda en el log (spy)', async () => {
    ejecutarBackup.mockImplementation(() => {
      throw new Error('disco lleno');
    });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const token = await login(app, 'admin', 'admin123');
    await abrirCaja(token);

    const res = await vender(token, 1);

    expect(res.status).toBe(201);
    expect(db.get('invoices').size().value()).toBe(1);
    expect(warn).toHaveBeenCalledWith('[Backup] No se pudo crear el respaldo:', 'disco lleno');
  });
});
