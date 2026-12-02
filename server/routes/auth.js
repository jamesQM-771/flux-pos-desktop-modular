const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { authenticate, JWT_SECRET, MIN_PASSWORD_LENGTH } = require('../middleware/auth');

router.post('/login', (req, res) => {
  const db = req.app.locals.db;
  const { username, password } = req.body;
  if (!username||!password) return res.status(400).json({ success:false, error:'Usuario y contrasena requeridos' });
  const user = db.get('users').find({ username, active:1 }).value();
  if (!user||!bcrypt.compareSync(password, user.password_hash))
    return res.status(401).json({ success:false, error:'Credenciales incorrectas' });
  db.get('users').find({ id:user.id }).assign({ last_login:new Date().toISOString() }).write();
  const token = jwt.sign({ id:user.id, username:user.username, full_name:user.full_name, role:user.role }, JWT_SECRET, { expiresIn:'12h' });
  res.json({ success:true, token, user:{ id:user.id, username:user.username, full_name:user.full_name, role:user.role, email:user.email } });
});

router.get('/me', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const user = db.get('users').find({ id:req.user.id }).value();
  if (!user) return res.status(404).json({ success:false, error:'Usuario no encontrado' });
  res.json({ success:true, user:{ id:user.id, username:user.username, full_name:user.full_name, role:user.role, email:user.email, last_login:user.last_login } });
});

router.post('/change-password', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const { current_password, new_password } = req.body;
  if (typeof new_password !== 'string' || new_password.length < MIN_PASSWORD_LENGTH)
    return res.status(400).json({ success:false, error:'La nueva contrasena debe tener al menos ' + MIN_PASSWORD_LENGTH + ' caracteres' });
  const user = db.get('users').find({ id:req.user.id }).value();
  if (!user) return res.status(404).json({ success:false, error:'Usuario no encontrado' });
  if (!bcrypt.compareSync(current_password, user.password_hash))
    return res.status(400).json({ success:false, error:'Contrasena actual incorrecta' });
  db.get('users').find({ id:user.id }).assign({ password_hash:bcrypt.hashSync(new_password,10) }).write();
  res.json({ success:true, message:'Contrasena actualizada' });
});

module.exports = router;
