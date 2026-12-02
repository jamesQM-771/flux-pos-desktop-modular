// Pruebas unitarias del servicio de precios (C1, C2 caja negra, C3 caja blanca).
const {
  normalizeFx,
  convertAmount,
  roundMoney,
  computeUnitPrice,
  calcularTotales,
} = require('../../server/services/pricing.service');

const FX = { copPerUsd: 4000, vesPerUsd: 40 };

describe('normalizeFx (partición de equivalencia de la tasa)', () => {
  test('acepta tasas positivas y las devuelve como número', () => {
    // Arrange
    const body = { copPerUsd: '4000', vesPerUsd: '40' };
    // Act
    const fx = normalizeFx(body);
    // Assert
    expect(fx).toEqual({ copPerUsd: 4000, vesPerUsd: 40 });
  });

  test.each([
    ['cero', { copPerUsd: 0, vesPerUsd: 40 }],
    ['negativa', { copPerUsd: -1, vesPerUsd: 40 }],
    ['no numérica', { copPerUsd: 'abc', vesPerUsd: 40 }],
    ['ausente', undefined],
  ])('rechaza una tasa COP %s', (_clase, body) => {
    expect(() => normalizeFx(body)).toThrow('1 USD = ? COP');
  });

  test('rechaza una tasa VES inválida aunque la COP sea válida', () => {
    expect(() => normalizeFx({ copPerUsd: 4000, vesPerUsd: 0 })).toThrow('1 USD = ? VES');
  });
});

describe('convertAmount', () => {
  test('devuelve el mismo monto cuando las monedas son iguales', () => {
    expect(convertAmount(150, 'COP', 'COP', FX)).toBe(150);
  });

  test('convierte COP a USD dividiendo por la tasa', () => {
    expect(convertAmount(8000, 'COP', 'USD', FX)).toBe(2);
  });

  test('convierte USD a VES multiplicando por la tasa', () => {
    expect(convertAmount(3, 'USD', 'VES', FX)).toBe(120);
  });

  test('convierte COP a VES pasando por USD', () => {
    expect(convertAmount(4000, 'COP', 'VES', FX)).toBe(40);
  });

  test('lanza error con una moneda no soportada', () => {
    expect(() => convertAmount(10, 'EUR', 'USD', FX)).toThrow('Moneda no soportada');
  });
});

describe('roundMoney', () => {
  test('redondea COP a pesos enteros', () => {
    expect(roundMoney(1234.5, 'COP')).toBe(1235);
  });

  test('redondea USD a dos decimales', () => {
    expect(roundMoney(10.005 + 0.0001, 'USD')).toBe(10.01);
  });
});

describe('computeUnitPrice (valores límite del margen)', () => {
  const product = { sale_price: 1000 };
  const config = { margin_unitario: 20, margin_mayorista: 10 };

  test('aplica el margen unitario a un cliente unitario', () => {
    expect(computeUnitPrice(product, 'unitario', config)).toBe(1200);
  });

  test('aplica el margen mayorista a un cliente mayorista', () => {
    expect(computeUnitPrice(product, 'mayorista', config)).toBeCloseTo(1100);
  });

  test.each([
    [-1, 1000],
    [0, 1000],
    [1, 1010],
  ])('con margen %p el precio es %p', (margin, esperado) => {
    expect(computeUnitPrice(product, 'unitario', { margin_unitario: margin })).toBeCloseTo(esperado);
  });

  test('usa margen 0 si el margen no es numérico', () => {
    expect(computeUnitPrice(product, 'unitario', { margin_unitario: 'x' })).toBe(1000);
  });

  test('devuelve 0 si el producto no tiene precio', () => {
    expect(computeUnitPrice({}, 'unitario', config)).toBe(0);
  });
});

describe('calcularTotales', () => {
  const lineas = [{ subtotal: 1000 }, { subtotal: 500 }];

  test('suma subtotales y aplica IVA cuando está habilitado', () => {
    expect(calcularTotales(lineas, { ivaEnabled: true, ivaRate: 19 })).toEqual({
      subtotal: 1500,
      ivaAmount: 285,
      total: 1785,
    });
  });

  test('no cobra IVA cuando está deshabilitado', () => {
    expect(calcularTotales(lineas, { ivaEnabled: false, ivaRate: 19 })).toEqual({
      subtotal: 1500,
      ivaAmount: 0,
      total: 1500,
    });
  });

  test('una venta sin líneas da totales en cero', () => {
    expect(calcularTotales([], { ivaEnabled: true, ivaRate: 19 }).total).toBe(0);
  });
});
