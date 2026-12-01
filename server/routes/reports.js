const router = require('express').Router();
const { authenticate } = require('../middleware/auth');

router.get('/dashboard', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const today = new Date().toISOString().split('T')[0];
  const monthStart = today.substring(0,7);
  const invoices = db.get('invoices').value().filter(i=>i.payment_status!=='cancelled');
  const todayInv = invoices.filter(i=>i.invoice_date.startsWith(today));
  const monthInv = invoices.filter(i=>i.invoice_date.startsWith(monthStart));
  const ar = db.get('accounts_receivable').value();
  const products = db.get('products').filter({active:1}).value();
  const lines = db.get('invoice_lines').value();
  const prods = db.get('products').value();

  const productSales = {};
  lines.forEach(l => {
    const inv = invoices.find(i=>i.id===l.invoice_id);
    if (!inv) return;
    if (!productSales[l.product_id]) productSales[l.product_id] = { qty_sold:0, revenue:0 };
    productSales[l.product_id].qty_sold += l.quantity;
    productSales[l.product_id].revenue += Number(l.total||0);
  });
  const brandSales = {};
  Object.entries(productSales).forEach(([pid,v]) => {
    const p = prods.find(x=>x.id===Number(pid));
    if (!p) return;
    if (!brandSales[p.brand]) brandSales[p.brand] = { qty:0, revenue:0 };
    brandSales[p.brand].qty += v.qty_sold;
    brandSales[p.brand].revenue += v.revenue;
  });
  const topProducts = Object.entries(productSales).map(([pid,v]) => {
    const p = prods.find(x=>x.id===Number(pid));
    return { brand:p?.brand, model:p?.model, ...v };
  }).sort((a,b)=>b.qty_sold-a.qty_sold).slice(0,5);

  res.json({
    success: true,
    today_sales: { count:todayInv.length, total:todayInv.reduce((s,i)=>s+Number(i.total||0),0) },
    month_sales: { count:monthInv.length, total:monthInv.reduce((s,i)=>s+Number(i.total||0),0) },
    pending_cxc: { count:ar.filter(a=>!['paid','written_off'].includes(a.status)).length, total:ar.filter(a=>!['paid','written_off'].includes(a.status)).reduce((s,a)=>s+Number(a.balance||0),0) },
    overdue_cxc: { count:ar.filter(a=>a.status==='overdue').length, total:ar.filter(a=>a.status==='overdue').reduce((s,a)=>s+Number(a.balance||0),0) },
    low_stock: products.filter(p=>p.stock<=p.min_stock).length,
    out_stock: products.filter(p=>p.stock===0).length,
    top_products: topProducts,
    sales_by_brand: Object.entries(brandSales).map(([brand,v])=>({brand,...v})).sort((a,b)=>b.revenue-a.revenue),
    recent_invoices: invoices.sort((a,b)=>(b.invoice_date||'').localeCompare(a.invoice_date||'')).slice(0,10).map(i=>({
      ...i, customer_name: db.get('customers').find({id:i.customer_id}).value()?.full_name||''
    })),
  });
});

router.get('/search', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const { from, to, customer_id, user_id, payment_method, status } = req.query;
  let invoices = db.get('invoices').value().filter(i => i.payment_status !== 'cancelled');
  if (from) invoices = invoices.filter(i => i.invoice_date >= from);
  if (to) invoices = invoices.filter(i => i.invoice_date <= to + 'T23:59:59');
  if (customer_id) invoices = invoices.filter(i => i.customer_id === Number(customer_id));
  if (user_id) invoices = invoices.filter(i => i.user_id === Number(user_id));
  if (payment_method) invoices = invoices.filter(i => i.payment_method === payment_method);
  if (status) invoices = invoices.filter(i => i.payment_status === status);
  const customers = db.get('customers').value();
  const total_sales = invoices.reduce((s, i) => s + Number(i.total || 0), 0);
  const sales_count = invoices.length;
  const returns = db.get('returns').value().filter(r => r.status === 'approved');
  const total_returns = returns.reduce((s, r) => s + Number(r.refund_amount || 0), 0);
  const payment_breakdown = invoices.reduce((acc, inv) => {
    const key = inv.payment_method || 'other';
    if (!acc[key]) acc[key] = { method: key, total: 0, count: 0 };
    acc[key].total += Number(inv.total || 0);
    acc[key].count += 1;
    return acc;
  }, {});
  res.json({
    success: true,
    total_sales,
    total_returns,
    net_sales: total_sales - total_returns,
    sales_count,
    payment_breakdown: Object.values(payment_breakdown),
    invoices: invoices.sort((a, b) => (b.invoice_date||'').localeCompare(a.invoice_date||'')).slice(0, 50).map(i => ({
      id: i.id,
      invoice_number: i.invoice_number,
      total: i.total,
      payment_method: i.payment_method,
      payment_status: i.payment_status,
      invoice_date: i.invoice_date,
      customer_name: customers.find(c => c.id === i.customer_id)?.full_name || '',
    })),
  });
});

router.get('/sales', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const { from, to } = req.query;
  let invoices = db.get('invoices').value().filter(i=>i.payment_status!=='cancelled');
  if (from) invoices = invoices.filter(i=>i.invoice_date>=from);
  if (to) invoices = invoices.filter(i=>i.invoice_date<=to+'T23:59:59');
  const byDay = {};
  invoices.forEach(i => {
    const day = i.invoice_date.split('T')[0];
    if (!byDay[day]) byDay[day] = { period:day, count:0, total:0, iva:0 };
    byDay[day].count++;
    byDay[day].total += i.total;
    byDay[day].iva += Number(i.iva_amount||0);
  });
  res.json({ success:true, data: Object.values(byDay).sort((a,b)=>a.period.localeCompare(b.period)) });
});

module.exports = router;
