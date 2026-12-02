const router = require('express').Router();
const { authenticate, authorize } = require('../middleware/auth');
const { nextId } = require('../../database/migrate');
const { createBackup } = require('../services/backup-service');

router.get('/', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const { search, type, status, doc, date_op, date, date_end } = req.query;
  
  let returns = db.get('returns').value();
  const customers = db.get('customers').value();
  const products = db.get('products').value();
  const users = db.get('users').value();
  const invoices = db.get('invoices').value();
  
  let result = returns.map(r => {
    const cust = customers.find(c => c.id === r.customer_id) || {};
    const prod = products.find(p => p.id === r.product_id) || {};
    const inv = invoices.find(i => i.id === r.invoice_id) || {};
    const usr = users.find(u => u.id === r.user_id) || {};
    return {
      ...r,
      customer_name: cust.full_name || '',
      customer_doc: cust.doc_number || '',
      product_name: prod.brand ? prod.brand + ' ' + prod.model : '',
      user_name: usr.full_name || '',
      issuer_name: usr.full_name || '',
      invoice_number: inv.invoice_number || '',
    };
  });
  
  if (search) {
    const s = search.toLowerCase();
    result = result.filter(r => 
      (r.return_number || '').toLowerCase().includes(s) ||
      (r.customer_name || '').toLowerCase().includes(s) ||
      (r.product_name || '').toLowerCase().includes(s) ||
      (r.reason || '').toLowerCase().includes(s)
    );
  }
  
  if (type) result = result.filter(r => r.type === type);
  if (status) result = result.filter(r => r.status === status);
  
  if (doc) {
    const d = doc.toLowerCase();
    result = result.filter(r => (r.customer_doc || '').toLowerCase().includes(d) || (r.customer_name || '').toLowerCase().includes(d));
  }
  
  if (date_op && date) {
    const searchDate = new Date(date);
    searchDate.setHours(0, 0, 0, 0);
    
    result = result.filter(r => {
      const retDate = new Date(r.return_date);
      retDate.setHours(0, 0, 0, 0);
      
      switch (date_op) {
        case 'exact':
          return retDate.getTime() === searchDate.getTime();
        case 'after':
          return retDate >= searchDate;
        case 'before': {
          const endDate = new Date(searchDate);
          endDate.setHours(23, 59, 59, 999);
          return retDate <= endDate;
        }
        case 'between':
          if (date_end) {
            const endDate2 = new Date(date_end);
            endDate2.setHours(23, 59, 59, 999);
            return retDate >= searchDate && retDate <= endDate2;
          }
          return retDate >= searchDate;
        default:
          return true;
      }
    });
  }
  
  result.sort((a, b) => (b.return_date||'').localeCompare(a.return_date||''));
  res.json({ success: true, returns: result });
});

router.get('/:id', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const r = db.get('returns').find({ id: Number(req.params.id) }).value();
  if (!r) return res.status(404).json({ success: false, error: 'No encontrada' });
  const cust = db.get('customers').find({ id: r.customer_id }).value() || {};
  const prod = db.get('products').find({ id: r.product_id }).value() || {};
  const usr = db.get('users').find({ id: r.user_id }).value() || {};
  res.json({ success: true, return: { ...r, customer_name: cust.full_name, customer_doc: cust.doc_number, product_name: prod.brand ? prod.brand + ' ' + prod.model : '', user_name: usr.full_name } });
});

router.post('/', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const { invoice_id, customer_id, type='warranty', product_id, quantity=1, original_price, reason, purchase_date, notes, payment_method, refund_method } = req.body;
  const parsedQty = Number(quantity);
  if (!Number.isFinite(parsedQty) || parsedQty <= 0 || !Number.isInteger(parsedQty)) {
    return res.status(400).json({ success: false, error: 'La cantidad de devolución debe ser un entero mayor a 0' });
  }
  if (!reason || !String(reason).trim()) {
    return res.status(400).json({ success: false, error: 'El motivo de la devolución es obligatorio' });
  }
  const customer = db.get('customers').find({ id: Number(customer_id), active: 1 }).value();
  if (!customer) return res.status(404).json({ success: false, error: 'Cliente no encontrado' });
  if (product_id) {
    const product = db.get('products').find({ id: Number(product_id), active: 1 }).value();
    if (!product) return res.status(404).json({ success: false, error: 'Producto no encontrado' });
  }

  let openTurnId = null;
  const openTurn = db.get('cash_turns').find({ status: 'open' }).value();
  if (openTurn) openTurnId = openTurn.id;

  const seq = db.get('returns').size().value()+1;
  const id = nextId(db, 'returns');
  db.get('returns').push({
    id, return_number:'DEV-'+String(seq).padStart(5,'0'),
    invoice_id, customer_id:Number(customer_id), type,
    product_id:product_id?Number(product_id):null, quantity:parsedQty,
    original_price, reason, purchase_date,
    status:'pending', user_id:req.user.id, notes,
    turn_id: openTurnId,
    payment_method: payment_method || 'cash',
    refund_method: refund_method || payment_method || 'cash',
    return_date:new Date().toISOString()
  }).write();
  res.status(201).json({ success:true, return_id:id });
});

router.patch('/:id/process', authenticate, authorize('admin','warehouse'), (req, res) => {
  const db = req.app.locals.db;
  const { status, diagnosis, resolution, refund_amount, exchange_product_id } = req.body;
  const ret = db.get('returns').find({ id:Number(req.params.id) }).value();
  if (!ret) return res.status(404).json({ success:false, error:'No encontrada' });
  const parsedRefund = Number(refund_amount || 0);
  if (!Number.isFinite(parsedRefund) || parsedRefund < 0) {
    return res.status(400).json({ success:false, error:'El reembolso no puede ser negativo' });
  }

  const refundMethod = ret.refund_method || ret.payment_method || 'cash';

  db.get('returns').find({ id:ret.id }).assign({
    status, diagnosis, resolution,
    refund_amount:parsedRefund,
    refund_method: refundMethod,
    exchange_product_id,
    processed_date:new Date().toISOString()
  }).write();

  if (status==='approved') {
    if (ret.product_id) {
      const p = db.get('products').find({ id:ret.product_id }).value();
      if (!p) return res.status(404).json({ success:false, error:'Producto de devolución no encontrado' });
      const beforeStock = p.stock||0; // assign() muta p (DEF-04)
      const newStock = beforeStock+ret.quantity;
      db.get('products').find({ id:ret.product_id }).assign({ stock:newStock }).write();
      const mid = nextId(db,'movements');
      db.get('stock_movements').push({ id:mid, product_id:ret.product_id, type:'return', quantity:ret.quantity, before_stock:beforeStock, after_stock:newStock, reference_id:ret.id, reference_type:'return', user_id:req.user.id, created_at:new Date().toISOString() }).write();
    }

    if (parsedRefund > 0 && refundMethod === 'cash') {
      const turnId = ret.turn_id;
      if (turnId) {
        const turn = db.get('cash_turns').find({ id: turnId, status: 'open' }).value();
        if (turn) {
          const mid = nextId(db, 'cash_movements');
          db.get('cash_movements').push({
            id: mid,
            turn_id: turnId,
            type: 'expense',
            subtype: 'refund',
            concept: 'Devolución ' + (ret.return_number || '#' + ret.id) + ' - ' + (ret.reason || ''),
            amount: parsedRefund,
            user_id: req.user.id,
            annulled: false,
            created_at: new Date().toISOString(),
          }).write();
        }
      }
    }

    if (ret.invoice_id) {
      const inv = db.get('invoices').find({ id: Number(ret.invoice_id) }).value();
      if (inv) {
        const currentReturned = Number(inv.returned_amount || 0);
        const newReturned = currentReturned + parsedRefund;
        const paidAmount = Number(inv.paid_amount || 0);
        const assignData = { returned_amount: newReturned };
        if (paidAmount > 0 && newReturned >= paidAmount) {
          assignData.payment_status = 'returned';
        }
        db.get('invoices').find({ id: inv.id }).assign(assignData).write();
      }
    }
  }

  try { createBackup(db); } catch (e) { console.warn('[Backup] No se pudo crear el respaldo:', e.message); }
  res.json({ success:true });
});

module.exports = router;
