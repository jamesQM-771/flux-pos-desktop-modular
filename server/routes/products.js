const router = require('express').Router();
const { authenticate, authorize } = require('../middleware/auth');
const { nextId } = require('../../database/migrate');
const { ejecutarBackup } = require('../services/backup-service');

function num(value) {
  return Number(value);
}

function assertNonNegative(value, fieldLabel) {
  const n = num(value);
  if (!Number.isFinite(n) || n < 0) throw new Error(fieldLabel + ' no puede ser negativo');
  return n;
}

function assertPositive(value, fieldLabel) {
  const n = num(value);
  if (!Number.isFinite(n) || n <= 0) throw new Error(fieldLabel + ' debe ser mayor a 0');
  return n;
}

router.get('/', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const { search, brand, quality, low_stock, active = '1' } = req.query;
  let products = db.get('products').filter({ active: Number(active) }).value();
  if (search) {
    const s = search.toLowerCase();
    products = products.filter(p =>
      (p.brand||'').toLowerCase().includes(s) ||
      (p.model||'').toLowerCase().includes(s) ||
      (p.compatible_models||'').toLowerCase().includes(s) ||
      (p.sku||'').toLowerCase().includes(s) ||
      (p.external_id||'').toLowerCase().includes(s)
    );
  }
  if (brand) products = products.filter(p => p.brand === brand);
  if (quality) products = products.filter(p => p.quality === quality);
  if (low_stock === 'true') products = products.filter(p => p.stock <= p.min_stock);
  products = products.sort((a,b) => a.brand.localeCompare(b.brand));
  res.json({ success: true, products, total: products.length });
});

router.get('/brands', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const brands = [...new Set(db.get('products').filter({active:1}).map('brand').value())].sort();
  res.json({ success: true, brands });
});

router.get('/stats', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const products = db.get('products').filter({active:1}).value();
  const brands = {};
  products.forEach(p => {
    if (!brands[p.brand]) brands[p.brand] = { skus: 0, units: 0 };
    brands[p.brand].skus++;
    brands[p.brand].units += p.stock;
  });
  res.json({ success: true, stats: {
    total_skus: products.length,
    total_units: products.reduce((s,p) => s+p.stock, 0),
    low_stock: products.filter(p => p.stock <= p.min_stock).length,
    out_of_stock: products.filter(p => p.stock === 0).length,
    total_cost: products.reduce((s,p) => s+(p.cost*p.stock), 0),
    total_sale_cop: products.reduce((s,p) => s+(p.sale_price*p.stock), 0),
    by_brand: Object.entries(brands).map(([brand,v]) => ({ brand, ...v })).sort((a,b) => b.units-a.units),
  }});
});

/**
 * GET /api/products/next-external-id
 * Devuelve el siguiente ID externo disponible en formato NNNN (ej. "0042").
 * Busca el valor numérico máximo entre todos los external_id registrados y retorna max+1.
 */
router.get('/next-external-id', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const allProducts = db.get('products').value() || [];
  let maxNum = 0;
  allProducts.forEach(p => {
    const n = parseInt(p.external_id, 10);
    if (Number.isFinite(n) && n > maxNum) maxNum = n;
  });
  const next = String(maxNum + 1).padStart(4, '0');
  res.json({ success: true, next_external_id: next, last_used: maxNum });
});

router.get('/:id', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const p = db.get('products').find({ id: Number(req.params.id) }).value();
  if (!p) return res.status(404).json({ success: false, error: 'Producto no encontrado' });
  const movements = db.get('stock_movements').filter({ product_id: p.id }).sortBy('created_at').reverse().take(20).value();
  res.json({ success: true, product: p, movements });
});

router.post('/', authenticate, authorize('admin','warehouse'), (req, res) => {
  const db = req.app.locals.db;
  const { product_type='PANTALLA', brand, model, compatible_models, sku, external_id, quality='ORI', color='Negro', cost=0, cost_cop=0, sale_price=0, stock=0, min_stock=5, warranty_months=18 } = req.body;
  if (!brand || !model || !sku) return res.status(400).json({ success: false, error: 'brand, model y sku son requeridos' });
  if (db.get('products').find({ sku }).value()) return res.status(409).json({ success: false, error: 'SKU ya existe' });
  try {
    const safeCost = assertNonNegative(cost, 'El costo');
    const safeSalePrice = assertPositive(sale_price, 'El precio de venta');
    const safeStock = assertNonNegative(stock, 'El stock');
    const safeMinStock = assertNonNegative(min_stock, 'El stock mínimo');
    const safeWarranty = assertNonNegative(warranty_months, 'La garantía');
    const safeCostCop = assertNonNegative(cost_cop, 'El costo COP');

    const id = nextId(db, 'products');
    const product = {
      id,
      product_type,
      brand,
      model,
      compatible_models,
      sku,
      external_id,
      quality,
      color,
      cost: safeCost,
      cost_cop: safeCostCop,
      sale_price: safeSalePrice,
      min_sale_price: safeSalePrice * 0.9,
      stock: safeStock,
      min_stock: safeMinStock,
      warranty_months: safeWarranty,
      active:1,
      supplier_id:1,
      created_at:new Date().toISOString(),
      updated_at:new Date().toISOString()
    };
    db.get('products').push(product).write();
    try { ejecutarBackup(db, 'sale'); } catch (e) { console.warn('[Backup] No se pudo crear el respaldo:', e.message); }
    return res.status(201).json({ success: true, product });
  } catch (e) {
    return res.status(400).json({ success: false, error: e.message });
  }
});

router.put('/:id', authenticate, authorize('admin','warehouse'), (req, res) => {
  const db = req.app.locals.db;
  const id = Number(req.params.id);
  const p = db.get('products').find({ id }).value();
  if (!p) return res.status(404).json({ success: false, error: 'No encontrado' });
  try {
    const updates = { ...req.body };
    if (updates.cost !== undefined) updates.cost = assertNonNegative(updates.cost, 'El costo');
    if (updates.cost_cop !== undefined) updates.cost_cop = assertNonNegative(updates.cost_cop, 'El costo COP');
    if (updates.sale_price !== undefined) updates.sale_price = assertPositive(updates.sale_price, 'El precio de venta');
    if (updates.stock !== undefined) updates.stock = assertNonNegative(updates.stock, 'El stock');
    if (updates.min_stock !== undefined) updates.min_stock = assertNonNegative(updates.min_stock, 'El stock mínimo');
    if (updates.warranty_months !== undefined) updates.warranty_months = assertNonNegative(updates.warranty_months, 'La garantía');
    if (updates.sku && updates.sku !== p.sku) {
      const exists = db.get('products').find({ sku: updates.sku }).value();
      if (exists) return res.status(409).json({ success: false, error: 'SKU ya existe' });
    }
    if (updates.sale_price !== undefined) updates.min_sale_price = updates.sale_price * 0.9;
    updates.id = id;
    updates.updated_at = new Date().toISOString();
    const beforeStock = p.stock; // assign() muta p (DEF-04)
    db.get('products').find({ id }).assign(updates).write();
    if (updates.stock !== undefined && updates.stock !== beforeStock) {
      const mid = nextId(db, 'movements');
      db.get('stock_movements').push({
        id: mid,
        product_id: id,
        type: 'adjustment',
        quantity: updates.stock - beforeStock,
        before_stock: beforeStock,
        after_stock: updates.stock,
        notes: 'Ajuste manual desde edición de producto',
        user_id: req.user.id,
        created_at: new Date().toISOString(),
      }).write();
    }
    try { ejecutarBackup(db, 'sale'); } catch (e) { console.warn('[Backup] No se pudo crear el respaldo:', e.message); }
    return res.json({ success: true, product: db.get('products').find({ id }).value() });
  } catch (e) {
    return res.status(400).json({ success: false, error: e.message });
  }
});

router.patch('/:id/stock', authenticate, authorize('admin','warehouse'), (req, res) => {
  const db = req.app.locals.db;
  const id = Number(req.params.id);
  const { quantity, notes } = req.body;
  const p = db.get('products').find({ id }).value();
  if (!p) return res.status(404).json({ success: false, error: 'No encontrado' });
  const qty = Number(quantity);
  if (!Number.isFinite(qty)) return res.status(400).json({ success: false, error: 'Cantidad inválida' });
  const beforeStock = p.stock; // assign() muta p (DEF-04)
  const newStock = beforeStock + qty;
  if (newStock < 0) return res.status(400).json({ success: false, error: 'El stock no puede quedar en negativo' });
  db.get('products').find({ id }).assign({ stock: newStock, updated_at: new Date().toISOString() }).write();
  const mid = nextId(db, 'movements');
  db.get('stock_movements').push({ id:mid, product_id:id, type:'adjustment', quantity:qty, before_stock:beforeStock, after_stock:newStock, notes, user_id:req.user.id, created_at:new Date().toISOString() }).write();
  try { ejecutarBackup(db, 'sale'); } catch (e) { console.warn('[Backup] No se pudo crear el respaldo:', e.message); }
  res.json({ success: true, stock: newStock });
});

router.delete('/:id', authenticate, authorize('admin','warehouse'), (req, res) => {
  const db = req.app.locals.db;
  db.get('products').find({ id: Number(req.params.id) }).assign({ active: 0 }).write();
  res.json({ success: true });
});

module.exports = router;
