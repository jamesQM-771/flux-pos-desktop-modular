const router = require('express').Router();
const { authenticate, authorize } = require('../middleware/auth');
const { nextId } = require('../../database/migrate');

router.get('/', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const { status, customer_id, overdue } = req.query;
  const now = new Date().toISOString().split('T')[0];
  // Auto-marcar vencidas
  db.get('accounts_receivable').filter(a => a.status==='pending' && a.due_date < now).each(a => { db.get('accounts_receivable').find({id:a.id}).assign({status:'overdue'}).write(); }).value();
  let records = db.get('accounts_receivable').value();
  if (status && status!=='overdue') records = records.filter(r => r.status===status);
  if (overdue==='true') records = records.filter(r => r.due_date < now && !['paid','written_off'].includes(r.status));
  if (customer_id) records = records.filter(r => r.customer_id===Number(customer_id));
  const customers = db.get('customers').value();
  const invoices = db.get('invoices').value();
  records = records.map(r => ({
    ...r,
    customer_name: customers.find(c=>c.id===r.customer_id)?.full_name || '',
    doc_number: customers.find(c=>c.id===r.customer_id)?.doc_number || '',
    phone: customers.find(c=>c.id===r.customer_id)?.phone || '',
    invoice_number: invoices.find(i=>i.id===r.invoice_id)?.invoice_number || '',
    invoice_date: invoices.find(i=>i.id===r.invoice_id)?.invoice_date || '',
    payment_method: invoices.find(i=>i.id===r.invoice_id)?.payment_method || '',
  })).sort((a,b) => a.due_date.localeCompare(b.due_date));
  const all = db.get('accounts_receivable').value();
  const summary = {
    total_pending: all.filter(a=>!['paid','written_off'].includes(a.status)).reduce((s,a)=>s+a.balance,0),
    total_overdue: all.filter(a=>a.status==='overdue').reduce((s,a)=>s+a.balance,0),
    total_collected: all.filter(a=>a.status==='paid').reduce((s,a)=>s+a.original_amount,0),
    overdue_count: all.filter(a=>a.status==='overdue').length,
    pending_count: all.filter(a=>!['paid','written_off'].includes(a.status)).length,
  };
  res.json({ success: true, records, summary });
});

router.get('/customer/:customerId', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const records = db.get('accounts_receivable').filter({ customer_id: Number(req.params.customerId) }).value();
  res.json({ success:true, records, total_balance: records.filter(r=>!['paid','written_off'].includes(r.status)).reduce((s,r)=>s+r.balance,0) });
});

router.get('/:id', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const ar = db.get('accounts_receivable').find({ id: Number(req.params.id) }).value();
  if (!ar) return res.status(404).json({ success: false, error: 'No encontrada' });
  const customer = db.get('customers').find({ id: ar.customer_id }).value();
  const invoice = db.get('invoices').find({ id: ar.invoice_id }).value();
  const payments = db.get('ar_payments').filter({ ar_id: ar.id }).value();
  res.json({ success: true, ar: { ...ar, customer_name:customer?.full_name, phone:customer?.phone, invoice_number:invoice?.invoice_number, invoice_date:invoice?.invoice_date }, payments });
});

router.post('/:id/pay', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const baseCurrency = String(db.get('config.currency').value() || 'COP').toUpperCase();
  const { amount, currency, exchange_rate, payment_method, bank_name, reference, notes } = req.body;
  const parsedForeignAmount = Number(amount);
  if (!Number.isFinite(parsedForeignAmount) || parsedForeignAmount <= 0) return res.status(400).json({ success:false, error:'Monto invalido' });
  
  const cur = String(currency || baseCurrency).toUpperCase();
  const rate = Number(exchange_rate) || 1;
  
  let baseAmount = parsedForeignAmount;
  if (cur !== baseCurrency) {
    if (baseCurrency === 'USD') baseAmount = parsedForeignAmount / rate;
    else if (baseCurrency === 'COP' && cur === 'USD') baseAmount = parsedForeignAmount * rate;
    else if (baseCurrency === 'VES' && cur === 'USD') baseAmount = parsedForeignAmount * rate;
    else baseAmount = parsedForeignAmount / rate; 
  }
  
  const ar = db.get('accounts_receivable').find({ id: Number(req.params.id) }).value();
  if (!ar) return res.status(404).json({ success:false, error:'No encontrada' });
  if (ar.status==='paid') return res.status(400).json({ success:false, error:'Ya esta pagada' });
  
  const toPayBase = Math.min(baseAmount, ar.balance);
  const newPaid = ar.paid_amount + toPayBase;
  const newBalance = ar.balance - toPayBase;
  const newStatus = newBalance <= 0.01 ? 'paid' : 'partial';
  
  db.get('accounts_receivable').find({ id: ar.id }).assign({ paid_amount:newPaid, balance:newBalance, status:newStatus, updated_at:new Date().toISOString() }).write();
  
  const openTurn2 = db.get('cash_turns').find({ status: 'open' }).value();

  const pid = nextId(db, 'ar_payments');
  db.get('ar_payments').push({ 
    id:pid, 
    ar_id:ar.id, 
    amount:toPayBase, 
    payment_method, 
    currency: cur,
    amount_foreign: parsedForeignAmount,
    exchange_rate: rate,
    bank_name: bank_name || null,
    reference: reference || null, 
    notes, 
    user_id:req.user.id, 
    turn_id: openTurn2 ? openTurn2.id : null,
    payment_date:new Date().toISOString() 
  }).write();

  if (payment_method === 'cash') {
    const openTurn = db.get('cash_turns').find({ status: 'open' }).value();
    if (openTurn) {
      const mid = nextId(db, 'cash_movements');
      db.get('cash_movements').push({
        id: mid,
        turn_id: openTurn.id,
        type: 'income',
        subtype: 'abono',
        concept: 'Abono CxC F-' + (db.get('invoices').find({ id: ar.invoice_id }).value()?.invoice_number || ar.id) + ' (' + cur + ' ' + parsedForeignAmount + ')',
        amount: toPayBase,
        currency: cur,
        amount_foreign: parsedForeignAmount,
        bank_name: null,
        reference_number: null,
        user_id: req.user.id,
        annulled: false,
        created_at: new Date().toISOString()
      }).write();
    }
  }
  
  if (newStatus==='paid') db.get('invoices').find({ id:ar.invoice_id }).assign({ payment_status:'paid', paid_amount:ar.original_amount }).write();
  res.json({ success:true, paid:toPayBase, balance:newBalance, status:newStatus, message:'Abono de '+cur+' '+parsedForeignAmount.toLocaleString('es-CO')+' registrado' });
});

module.exports = router;
