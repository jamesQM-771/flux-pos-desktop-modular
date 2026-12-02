const router = require('express').Router();
const { authenticate } = require('../middleware/auth');
const { nextId } = require('../../database/migrate');
const { ejecutarBackup } = require('../services/backup-service');

function buildTurnReport(db, turn) {
  const movements = db.get('cash_movements').filter({ turn_id: turn.id }).value();
  const activeMovements = movements.filter(m => !m.annulled);
  const invoices = db.get('invoices').filter({ turn_id: turn.id }).value();
  const baseCurrency = String(db.get('config.currency').value() || 'COP').toUpperCase();
  const isSaleMovement = (m) => m.subtype === 'sale' || (!m.subtype && String(m.concept || '').startsWith('Venta '));
  const splitAmountToBase = (sp, inv) => {
    const amount = Number(sp.amount || 0);
    const currency = String(sp.currency || baseCurrency).toUpperCase();
    const storedBase = Number(sp.amount_base);
    if (Number.isFinite(storedBase) && storedBase > 0) return storedBase;
    if (currency === baseCurrency) return amount;
    const fx = inv.fx_snapshot || {};
    const copPerUsd = Number(fx.copPerUsd || fx.cop_per_usd || 0);
    const vesPerUsd = Number(fx.vesPerUsd || fx.ves_per_usd || 0);
    if (currency === 'USD' && baseCurrency === 'COP' && copPerUsd > 0) return amount * copPerUsd;
    if (currency === 'COP' && baseCurrency === 'USD' && copPerUsd > 0) return amount / copPerUsd;
    if (currency === 'USD' && baseCurrency === 'VES' && vesPerUsd > 0) return amount * vesPerUsd;
    if (currency === 'VES' && baseCurrency === 'USD' && vesPerUsd > 0) return amount / vesPerUsd;
    if (currency === 'COP' && baseCurrency === 'VES' && copPerUsd > 0 && vesPerUsd > 0) return (amount / copPerUsd) * vesPerUsd;
    if (currency === 'VES' && baseCurrency === 'COP' && copPerUsd > 0 && vesPerUsd > 0) return (amount / vesPerUsd) * copPerUsd;
    return amount;
  };

  const openingBalance = Number(turn.opening_balance || 0);

  const manualIncomes = activeMovements
    .filter(m => m.type === 'income' && !isSaleMovement(m) && m.subtype !== 'abono')
    .reduce((s, m) => s + Number(m.amount || 0), 0);
  const manualExpenses = activeMovements
    .filter(m => m.type === 'expense' && m.subtype !== 'refund')
    .reduce((s, m) => s + Number(m.amount || 0), 0);

  const cashSalesMovements = activeMovements
    .filter(m => m.type === 'income' && isSaleMovement(m));
  const cashSalesIncome = cashSalesMovements.reduce((s, m) => s + Number(m.amount || 0), 0);

  const abonoMovements = activeMovements
    .filter(m => m.type === 'income' && m.subtype === 'abono');
  const cashAbonosIncome = abonoMovements.reduce((s, m) => s + Number(m.amount || 0), 0);

  const refundMovements = activeMovements
    .filter(m => m.type === 'expense' && m.subtype === 'refund');
  const cashRefundsExpense = refundMovements.reduce((s, m) => s + Number(m.amount || 0), 0);

  const expectedBalance = openingBalance + cashSalesIncome + cashAbonosIncome + manualIncomes - manualExpenses - cashRefundsExpense;

  const totalIncome = activeMovements.filter(m => m.type === 'income' || m.type === 'opening').reduce((s, m) => s + Number(m.amount || 0), 0);
  const totalExpense = activeMovements.filter(m => m.type === 'expense').reduce((s, m) => s + Number(m.amount || 0), 0);

  const paymentBreakdown = invoices.reduce((acc, inv) => {
    const splits = (inv.payment_splits && Array.isArray(inv.payment_splits)) ? inv.payment_splits : [{ method: inv.payment_method || 'other', amount: Number(inv.paid_amount || inv.total || 0) }];
    splits.forEach(sp => {
      const key = sp.method || 'other';
      if (!acc[key]) acc[key] = { method: key, total: 0, count: 0 };
      const baseAmt = splitAmountToBase(sp, inv);
      acc[key].total += baseAmt;
      acc[key].count += 1;
    });
    return acc;
  }, {});

  let returnData = { total_refunds: 0, count: 0, by_method: {} };
  const invoicesInTurn = invoices.map(i => i.id);
  if (invoicesInTurn.length > 0) {
    const turnReturns = db.get('returns').filter(r =>
      r.turn_id === turn.id || invoicesInTurn.includes(r.invoice_id)
    ).value();
    const approvedReturns = turnReturns.filter(r => r.status === 'approved' && r.refund_amount > 0);
    returnData.count = approvedReturns.length;
    returnData.total_refunds = approvedReturns.reduce((s, r) => s + Number(r.refund_amount || 0), 0);
    returnData.by_method = approvedReturns.reduce((acc, r) => {
      const method = r.refund_method || r.payment_method || 'cash';
      if (!acc[method]) acc[method] = 0;
      acc[method] += Number(r.refund_amount || 0);
      return acc;
    }, {});
  }

  let abonoData = { total_abonos: 0, count: 0, by_method: {} };
  const turnAbonos = db.get('ar_payments').filter({ turn_id: turn.id }).value();
  abonoData.count = turnAbonos.length;
  abonoData.total_abonos = turnAbonos.reduce((s, p) => s + Number(p.amount || 0), 0);
  abonoData.by_method = turnAbonos.reduce((acc, p) => {
    const method = p.payment_method || 'cash';
    if (!acc[method]) acc[method] = 0;
    acc[method] += Number(p.amount || 0);
    return acc;
  }, {});

  return {
    turn,
    totals: {
      total_income: totalIncome,
      total_expense: totalExpense,
      expected_balance: expectedBalance,
      opening_balance: openingBalance,
      cash_sales: cashSalesIncome,
      cash_abonos: cashAbonosIncome,
      cash_refunds: cashRefundsExpense,
      manual_incomes: manualIncomes,
      manual_expenses: manualExpenses,
      sales_total: invoices.reduce((s, i) => s + Number(i.total || 0), 0),
      sales_paid_total: invoices.reduce((s, i) => s + Number(i.paid_amount || 0), 0),
      sales_count: invoices.length,
    },
    payment_breakdown: Object.values(paymentBreakdown),
    returns: returnData,
    abonos: abonoData,
    movements: movements,
    invoices: invoices.map(i => ({
      id: i.id,
      invoice_number: i.invoice_number,
      total: i.total,
      paid_amount: i.paid_amount,
      payment_method: i.payment_method,
      payment_status: i.payment_status,
      invoice_date: i.invoice_date,
      payment_splits: i.payment_splits || [],
    })),
  };
}

router.post('/open', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const open = db.get('cash_turns').find({ user_id: req.user.id, status: 'open' }).value();
  if (open) return res.status(409).json({ success: false, error: 'Ya tienes un turno abierto', turn_id: open.id });

  const anyOpen = db.get('cash_turns').find({ status: 'open' }).value();
  if (anyOpen && anyOpen.user_id !== req.user.id) {
    const user = db.get('users').find({ id: anyOpen.user_id }).value();
    return res.status(409).json({
      success: false,
      error: 'El usuario ' + (user?.full_name || 'otro usuario') + ' tiene un turno abierto. Debe cerrarlo antes de abrir otro.',
      other_user_turn_id: anyOpen.id,
    });
  }

  const { opening_balance = 0, notes } = req.body;
  const opening = Number(opening_balance);
  if (!Number.isFinite(opening) || opening < 0) return res.status(400).json({ success: false, error: 'El monto inicial debe ser un número mayor o igual a 0' });
  if (!notes || !String(notes).trim()) return res.status(400).json({ success: false, error: 'Debes indicar el nombre del turno o caja activa' });

  const id = nextId(db, 'turns');
  db.get('cash_turns').push({
    id,
    user_id: req.user.id,
    opening_balance: opening,
    status: 'open',
    notes: String(notes).trim(),
    opened_at: new Date().toISOString(),
  }).write();

  const mid = nextId(db, 'cash_movements');
  db.get('cash_movements').push({
    id: mid,
    turn_id: id,
    type: 'opening',
    subtype: 'opening',
    concept: 'Apertura de caja',
    amount: opening,
    user_id: req.user.id,
    annulled: false,
    created_at: new Date().toISOString(),
  }).write();

  res.status(201).json({ success: true, turn_id: id });
});

router.post('/close/:turnId', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const turn = db.get('cash_turns').find({ id: Number(req.params.turnId), user_id: req.user.id, status: 'open' }).value();
  if (!turn) return res.status(404).json({ success: false, error: 'Turno no encontrado o ya cerrado' });
  const { closing_balance, notes } = req.body;
  const closing = Number(closing_balance);
  if (!Number.isFinite(closing) || closing < 0) return res.status(400).json({ success: false, error: 'El monto final debe ser un número mayor o igual a 0' });

  const report = buildTurnReport(db, turn);
  const expected = report.totals.expected_balance;
  const diff = closing - expected;

  db.get('cash_turns').find({ id: turn.id }).assign({
    status: 'closed',
    closing_balance: closing,
    expected_balance: expected,
    difference: diff,
    closed_at: new Date().toISOString(),
    notes: notes || turn.notes,
  }).write();

  try { ejecutarBackup(db, 'sale'); } catch (e) { console.warn('[Backup] No se pudo crear el respaldo:', e.message); }

  res.json({
    success: true,
    expected,
    difference: diff,
    closing_balance: closing,
    totals: report.totals,
    payment_breakdown: report.payment_breakdown,
    returns: report.returns,
    abonos: report.abonos,
  });
});

router.get('/current', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const turn = db.get('cash_turns').filter({ user_id: req.user.id, status: 'open' }).sortBy('opened_at').last().value();
  if (!turn) return res.json({ success: true, turn: null });
  const report = buildTurnReport(db, turn);
  res.json({
    success: true,
    turn,
    movements: report.movements,
    totals: report.totals,
    payment_breakdown: report.payment_breakdown,
    returns: report.returns,
    abonos: report.abonos,
  });
});

router.get('/any-open', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const openTurn = db.get('cash_turns').find({ status: 'open' }).value();
  if (!openTurn) return res.json({ success: true, open_turn: null });
  const user = db.get('users').find({ id: openTurn.user_id }).value();
  res.json({
    success: true,
    open_turn: {
      id: openTurn.id,
      user_id: openTurn.user_id,
      user_name: user?.full_name || 'Usuario',
      opened_at: openTurn.opened_at,
      notes: openTurn.notes,
    },
  });
});

router.get('/report/x-current', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const turn = db.get('cash_turns').filter({ user_id: req.user.id, status: 'open' }).sortBy('opened_at').last().value();
  if (!turn) return res.status(404).json({ success: false, error: 'No hay turno abierto' });
  res.json({ success: true, type: 'X', ...buildTurnReport(db, turn) });
});

router.get('/report/z-today', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const day = req.query.date || new Date().toISOString().split('T')[0];
  const turns = db.get('cash_turns').filter(t =>
    t.user_id === req.user.id &&
    t.status === 'closed' &&
    (t.closed_at || '').startsWith(day)
  ).value();
  const reports = turns.map(turn => buildTurnReport(db, turn));
  const totals = reports.reduce((acc, r) => {
    acc.sales_total += r.totals.sales_total;
    acc.sales_paid_total += r.totals.sales_paid_total;
    acc.sales_count += r.totals.sales_count;
    acc.total_income += r.totals.total_income;
    acc.total_expense += r.totals.total_expense;
    acc.expected_balance += r.totals.expected_balance;
    acc.cash_sales += r.totals.cash_sales;
    acc.cash_refunds += r.totals.cash_refunds;
    acc.cash_abonos += r.totals.cash_abonos;
    acc.manual_incomes += r.totals.manual_incomes;
    acc.manual_expenses += r.totals.manual_expenses;
    acc.returns_total += r.returns.total_refunds;
    acc.abonos_total += r.abonos.total_abonos;
    return acc;
  }, { sales_total: 0, sales_paid_total: 0, sales_count: 0, total_income: 0, total_expense: 0, expected_balance: 0, cash_sales: 0, cash_refunds: 0, cash_abonos: 0, manual_incomes: 0, manual_expenses: 0, returns_total: 0, abonos_total: 0 });
  res.json({ success: true, type: 'Z', date: day, turns_count: turns.length, totals, turns: reports });
});

router.post('/movement', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const turn = db.get('cash_turns').filter({ user_id: req.user.id, status: 'open' }).sortBy('opened_at').last().value();
  if (!turn) return res.status(409).json({ success: false, error: 'No hay turno abierto. Abre caja antes de registrar movimientos.' });

  const { type, concept, amount } = req.body;
  const VALID_TYPES = ['income', 'expense'];
  if (!VALID_TYPES.includes(type)) {
    return res.status(400).json({ success: false, error: 'Tipo inválido. Use: income (entrada) o expense (salida).' });
  }
  const amt = Number(amount);
  if (!Number.isFinite(amt) || amt <= 0) {
    return res.status(400).json({ success: false, error: 'El monto debe ser un número mayor a 0.' });
  }
  const conceptStr = String(concept || '').trim();
  if (!conceptStr) {
    return res.status(400).json({ success: false, error: 'El concepto es requerido.' });
  }

  const mid = nextId(db, 'cash_movements');
  const movement = {
    id: mid,
    turn_id: turn.id,
    type,
    subtype: 'manual',
    concept: conceptStr,
    amount: amt,
    user_id: req.user.id,
    annulled: false,
    created_at: new Date().toISOString(),
  };
  db.get('cash_movements').push(movement).write();
  res.status(201).json({ success: true, movement });
});

router.post('/movement/:id/annul', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const mov = db.get('cash_movements').find({ id: Number(req.params.id) }).value();
  if (!mov) return res.status(404).json({ success: false, error: 'Movimiento no encontrado' });
  if (mov.annulled) return res.status(400).json({ success: false, error: 'El movimiento ya fue anulado' });
  if (mov.type === 'opening') return res.status(400).json({ success: false, error: 'No se puede anular la apertura de caja' });

  const turn = db.get('cash_turns').find({ id: mov.turn_id }).value();
  if (!turn || turn.status !== 'open') return res.status(400).json({ success: false, error: 'El turno asociado ya está cerrado' });

  db.get('cash_movements').find({ id: mov.id }).assign({
    annulled: true,
    annulled_by: req.user.id,
    annulled_at: new Date().toISOString(),
    annulled_reason: 'Anulado manualmente por ' + req.user.full_name,
  }).write();

  res.json({ success: true, message: 'Movimiento anulado' });
});

module.exports = router;
