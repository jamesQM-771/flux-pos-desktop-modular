// Servicio de precios: conversión de monedas, redondeo, precio unitario y totales de una venta.
// Funciones puras (sin BD ni HTTP) para poder probarlas de forma aislada.

const FX_CODES = ['USD', 'COP', 'VES'];

function normalizeFx(bodyFx) {
  const copPerUsd = Number(bodyFx?.copPerUsd);
  const vesPerUsd = Number(bodyFx?.vesPerUsd);
  if (!copPerUsd || copPerUsd <= 0) throw new Error('Indica una tasa válida: 1 USD = ? COP');
  if (!vesPerUsd || vesPerUsd <= 0) throw new Error('Indica una tasa válida: 1 USD = ? VES');
  return { copPerUsd, vesPerUsd };
}

function toUsd(amount, currency, fx) {
  if (currency === 'USD') return amount;
  if (currency === 'COP') return amount / fx.copPerUsd;
  if (currency === 'VES') return amount / fx.vesPerUsd;
  throw new Error('Moneda no soportada en conversión: ' + currency);
}

function fromUsd(amountUsd, currency, fx) {
  if (currency === 'USD') return amountUsd;
  if (currency === 'COP') return amountUsd * fx.copPerUsd;
  if (currency === 'VES') return amountUsd * fx.vesPerUsd;
  throw new Error('Moneda no soportada en conversión: ' + currency);
}

function convertAmount(amount, fromC, toC, fx) {
  if (fromC === toC) return amount;
  return fromUsd(toUsd(amount, fromC, fx), toC, fx);
}

function amountToBase(amount, currency, baseCurrency, fx) {
  if (currency === baseCurrency) return amount;
  if (!FX_CODES.includes(baseCurrency) || !FX_CODES.includes(currency)) {
    throw new Error('Para pagos multimon la moneda del negocio debe ser USD, COP o VES (Configuración)');
  }
  return convertAmount(amount, currency, baseCurrency, fx);
}

function roundMoney(n, currency) {
  if (currency === 'COP') return Math.round(n);
  return Math.round(n * 100) / 100;
}

function computeUnitPrice(product, customerType, config) {
  const rawMargin = customerType === 'mayorista' ? config.margin_mayorista : config.margin_unitario;
  const margin = Number(rawMargin);
  const safeMargin = Number.isFinite(margin) && margin >= 0 ? margin : 0;
  return Number(product.sale_price || 0) * (1 + safeMargin / 100);
}

function calcularTotales(lines, { ivaEnabled, ivaRate }) {
  const subtotal = lines.reduce((sum, line) => sum + line.subtotal, 0);
  const ivaAmount = ivaEnabled ? subtotal * (ivaRate / 100) : 0;
  return { subtotal, ivaAmount, total: subtotal + ivaAmount };
}

module.exports = {
  FX_CODES,
  normalizeFx,
  toUsd,
  fromUsd,
  convertAmount,
  amountToBase,
  roundMoney,
  computeUnitPrice,
  calcularTotales,
};
