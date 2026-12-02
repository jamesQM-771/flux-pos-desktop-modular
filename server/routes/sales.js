const router = require('express').Router();
const { authenticate } = require('../middleware/auth');
const { nextId } = require('../../database/migrate');
const { ejecutarBackup } = require('../services/backup-service');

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

router.post('/', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const baseCurrency = String(db.get('config.currency').value() || 'COP').toUpperCase();

  const {
    customer_id = 1,
    items,
    notes,
    is_credit = false,
    credit_days = 0,
    payment_method: legacyMethod,
    paid_amount: legacyPaid,
    fx_snapshot: bodyFx,
    document_currency: docCurrencyRaw,
    payment_splits: rawSplits,
  } = req.body;

  if (!items || !items.length) return res.status(400).json({ success: false, error: 'Se requieren items' });
  if (is_credit && (!Number.isFinite(Number(credit_days)) || Number(credit_days) < 0)) {
    return res.status(400).json({ success: false, error: 'Los días de crédito no pueden ser negativos' });
  }

  const openTurn = db.get('cash_turns').filter({ user_id: req.user.id, status: 'open' }).sortBy('opened_at').last().value();
  if (!openTurn) return res.status(409).json({ success: false, error: 'Debes abrir caja antes de registrar ventas' });

  const ivaRate = parseFloat(db.get('config.iva_rate').value() || 19);
  const config = db.get('config').value();
  const customer = db.get('customers').find({ id: Number(customer_id), active: 1 }).value();
  if (!customer) return res.status(404).json({ success: false, error: 'Cliente no encontrado' });
  const seqKey = 'pos_sequence';
  const seq = parseInt(config[seqKey] || 1);
  const invoiceNum = (config.pos_prefix || 'POS') + '-' + String(seq).padStart(6, '0');

  try {
    let subtotal = 0;
    const lines = [];
    for (const item of items) {
      const product = db.get('products').find({ id: Number(item.product_id), active: 1 }).value();
      if (!product) throw new Error('Producto ' + item.product_id + ' no encontrado');
      const qty = Number(item.quantity);
      if (!Number.isFinite(qty) || qty <= 0) throw new Error('Cantidad inválida para ' + product.brand + ' ' + product.model);
      if (!Number.isInteger(qty)) throw new Error('La cantidad debe ser un número entero para ' + product.brand + ' ' + product.model);
      if (product.stock < qty) throw new Error('Stock insuficiente para ' + product.brand + ' ' + product.model + '. Disponible: ' + product.stock);
      const unitPrice = computeUnitPrice(product, customer.client_type || 'unitario', config);
      if (!Number.isFinite(unitPrice) || unitPrice <= 0) throw new Error('Precio inválido para ' + product.brand + ' ' + product.model);
      const lineSubtotal = unitPrice * qty;
      subtotal += lineSubtotal;
      lines.push({ product, quantity: qty, unitPrice, subtotal: lineSubtotal });
    }

    const taxBase = subtotal;
    const ivaEnabled = config.iva_enabled === true || config.iva_enabled === 'true';
    const ivaAmount = ivaEnabled ? taxBase * (ivaRate / 100) : 0;
    const total = taxBase + ivaAmount;

    let fx = { copPerUsd: 0, vesPerUsd: 0 };
    let document_currency = baseCurrency;
    let document_total = total;
    let payment_splits = [];
    let payment_method = 'cash';
    let normalizedPaid = 0;

    if (is_credit) {
      payment_method = 'credit';
      normalizedPaid = 0;
      const wantDoc = String(docCurrencyRaw || baseCurrency).toUpperCase();
      if (wantDoc !== baseCurrency) {
        fx = normalizeFx(bodyFx);
        document_currency = wantDoc;
        if (!FX_CODES.includes(document_currency)) {
          throw new Error('Moneda de comprobante no válida (use USD, COP o VES)');
        }
        document_total = roundMoney(convertAmount(total, baseCurrency, document_currency, fx), document_currency);
      }
    } else {
      fx = normalizeFx(bodyFx);
      document_currency = String(docCurrencyRaw || baseCurrency).toUpperCase();
      if (!FX_CODES.includes(document_currency)) {
        throw new Error('Moneda de comprobante no válida (use USD, COP o VES)');
      }

      document_total = roundMoney(convertAmount(total, baseCurrency, document_currency, fx), document_currency);

      if (Array.isArray(rawSplits) && rawSplits.length > 0) {
        payment_splits = rawSplits.map((s) => ({
          method: String(s.method || 'cash'),
          currency: String(s.currency || baseCurrency).toUpperCase(),
          amount: Number(s.amount) || 0,
          amount_base: 0,
          bank_name: String(s.bank_name || '').trim(),
          reference_number: String(s.reference_number || '').trim(),
        }));
        let sumBase = 0;
        for (const sp of payment_splits) {
          if (!FX_CODES.includes(sp.currency)) throw new Error('Moneda de pago no válida: ' + sp.currency);
          if (sp.amount < 0) throw new Error('Montos de pago no pueden ser negativos');
          sp.amount_base = amountToBase(sp.amount, sp.currency, baseCurrency, fx);
          sumBase += sp.amount_base;
        }
        const tol = baseCurrency === 'COP' ? 2 : 0.02;
        if (Math.abs(sumBase - total) > tol) {
          throw new Error(
            'Los pagos no cuadran con el total. Suma en moneda base: ' +
              roundMoney(sumBase, baseCurrency) +
              ' · Total venta: ' +
              roundMoney(total, baseCurrency)
          );
        }
        normalizedPaid = Math.min(sumBase, total);
        const methods = [...new Set(payment_splits.map((p) => p.method))];
        payment_method = payment_splits.length > 1 || methods.length > 1 ? 'mixed' : payment_splits[0].method;
      } else {
        const pm = legacyMethod || 'cash';
        const paid = Number(legacyPaid ?? total);
        const bank_name = String(req.body.bank_name || '').trim();
        const reference_number = String(req.body.reference_number || '').trim();
        const sumBase = amountToBase(paid, document_currency, baseCurrency, fx);
        payment_splits = [{ method: pm, currency: document_currency, amount: paid, amount_base: sumBase, bank_name, reference_number }];
        const tol = baseCurrency === 'COP' ? 2 : 0.02;
        if (pm !== 'credit' && Math.abs(sumBase - total) > tol) {
          throw new Error('El monto cobrado no coincide con el total');
        }
        normalizedPaid = Math.min(sumBase, total);
        payment_method = pm;
      }
    }

    const appliedPaid = is_credit ? 0 : Math.min(normalizedPaid, total);
    const payStatus = is_credit ? 'pending' : appliedPaid >= total ? 'paid' : 'partial';
    const dueDate = is_credit ? new Date(Date.now() + credit_days * 86400000).toISOString().split('T')[0] : new Date().toISOString().split('T')[0];

    let fxPersist = {};
    if (!is_credit) fxPersist = fx && fx.copPerUsd ? fx : {};
    else if (document_currency !== baseCurrency) fxPersist = fx && fx.copPerUsd ? fx : {};

    const invoiceId = nextId(db, 'invoices');
    const invoice = {
      id: invoiceId,
      invoice_number: invoiceNum,
      invoice_type: 'pos',
      customer_id: Number(customer_id),
      user_id: req.user.id,
      turn_id: openTurn.id,
      subtotal,
      discount: 0,
      tax_base: taxBase,
      iva_rate: ivaRate,
      iva_amount: ivaAmount,
      total,
      payment_method,
      payment_status: payStatus,
      paid_amount: appliedPaid,
      due_date: dueDate,
      notes,
      dian_status: 'pending',
      invoice_date: new Date().toISOString(),
      created_at: new Date().toISOString(),
      document_currency,
      document_total,
      fx_snapshot: fxPersist,
      payment_splits: is_credit ? [] : payment_splits,
    };

    db.get('invoices').push(invoice).write();

    for (const line of lines) {
      const lineId = nextId(db, 'invoice_lines');
      const lineIva = ivaEnabled ? line.subtotal * (ivaRate / 100) : 0;
      db.get('invoice_lines')
        .push({
          id: lineId,
          invoice_id: invoiceId,
          product_id: line.product.id,
          quantity: line.quantity,
          unit_price: line.unitPrice,
          discount: 0,
          subtotal: line.subtotal,
          iva_rate: ivaRate,
          iva_amount: lineIva,
          total: line.subtotal + lineIva,
        })
        .write();
      const newStock = line.product.stock - line.quantity;
      db.get('products')
        .find({ id: line.product.id })
        .assign({ stock: newStock, updated_at: new Date().toISOString() })
        .write();
      const mid = nextId(db, 'movements');
      db.get('stock_movements')
        .push({
          id: mid,
          product_id: line.product.id,
          type: 'sale',
          quantity: -line.quantity,
          before_stock: line.product.stock,
          after_stock: newStock,
          reference_id: invoiceId,
          reference_type: 'invoice',
          user_id: req.user.id,
          created_at: new Date().toISOString(),
        })
        .write();
    }

    if (is_credit || payStatus === 'partial') {
      const arId = nextId(db, 'ar');
      const balance = total - appliedPaid;
      db.get('accounts_receivable')
        .push({
          id: arId,
          invoice_id: invoiceId,
          customer_id: Number(customer_id),
          original_amount: total,
          paid_amount: appliedPaid,
          balance,
          due_date: dueDate,
          status: 'pending',
          created_at: new Date().toISOString(),
        })
        .write();
    }

    if (!is_credit && appliedPaid > 0 && payment_splits.length) {
      for (const sp of payment_splits) {
        if (sp.method !== 'cash') continue;
        const baseAmt = amountToBase(sp.amount, sp.currency, baseCurrency, fx);
        if (baseAmt <= 0) continue;
        const cashMovId = nextId(db, 'cash_movements');
        db.get('cash_movements').push({
          id: cashMovId,
          turn_id: openTurn.id,
          type: 'income',
          subtype: 'sale',
          concept: 'Venta ' + invoiceNum + ' (' + sp.currency + ' ' + roundMoney(sp.amount, sp.currency) + ')' + (sp.bank_name ? ' - ' + sp.bank_name : '') + (sp.reference_number ? ' Ref:' + sp.reference_number : ''),
          amount: baseAmt,
          currency: sp.currency,
          amount_foreign: sp.amount,
          bank_name: sp.bank_name || null,
          reference_number: sp.reference_number || null,
          created_at: new Date().toISOString(),
        }).write();
      }
    }

    db.set('config.' + seqKey, String(seq + 1)).write();
    try { ejecutarBackup(db, 'sale'); } catch (e) { console.warn('[Backup] No se pudo crear el respaldo:', e.message); }
    res.status(201).json({
      success: true,
      invoice: { ...invoice, customer_name: customer?.full_name },
      invoice_number: invoiceNum,
    });
  } catch (e) {
    res.status(400).json({ success: false, error: e.message });
  }
});

module.exports = router;
