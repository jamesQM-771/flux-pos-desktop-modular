const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { nextId } = require('../../database/migrate');
const { authenticate, authorize, ROLES, MIN_PASSWORD_LENGTH } = require('../middleware/auth');

router.get('/', authenticate, authorize('admin'), (req, res) => {
  const db = req.app.locals.db;
  const users = db.get('users').value().map(u => ({ 
    id:u.id, username:u.username, full_name:u.full_name, 
    role:u.role, email:u.email, active:u.active, 
    last_login:u.last_login, created_at:u.created_at 
  }));
  res.json({ success:true, users });
});

router.get('/:id', authenticate, authorize('admin'), (req, res) => {
  const db = req.app.locals.db;
  const id = Number(req.params.id);
  const u = db.get('users').find({ id }).value();
  if (!u) return res.status(404).json({ success:false, error:'Usuario no encontrado' });
  res.json({ success:true, user: { id:u.id, username:u.username, full_name:u.full_name, role:u.role, email:u.email, active:u.active, last_login:u.last_login, created_at:u.created_at } });
});

router.post('/', authenticate, authorize('admin'), (req, res) => {
  const db = req.app.locals.db;
  const { username, full_name, password, role, email } = req.body;
  if (!username||!full_name||!password||!role) return res.status(400).json({ success:false, error:'Campos requeridos' });
  if (!ROLES.includes(role)) return res.status(400).json({ success:false, error:'Rol invalido. Use: ' + ROLES.join(', ') });
  if (String(password).length < MIN_PASSWORD_LENGTH) return res.status(400).json({ success:false, error:'La contrasena debe tener al menos ' + MIN_PASSWORD_LENGTH + ' caracteres' });
  if (db.get('users').find({ username }).value()) return res.status(409).json({ success:false, error:'Usuario ya existe' });
  const id = nextId(db,'users');
  db.get('users').push({ 
    id, username, full_name, 
    password_hash:bcrypt.hashSync(password,10), 
    role, email: email || '', 
    active:1, created_at:new Date().toISOString(), last_login:null 
  }).write();
  res.status(201).json({ success:true, user_id:id });
});

router.put('/:id', authenticate, authorize('admin'), (req, res) => {
  const db = req.app.locals.db;
  const id = Number(req.params.id);
  const existing = db.get('users').find({ id }).value();
  if (!existing) return res.status(404).json({ success:false, error:'Usuario no encontrado' });
  
  const { username, full_name, role, email, active, password } = req.body;
  const updates = {};
  
  if (username && username !== existing.username) {
    if (db.get('users').find({ username }).value()) {
      return res.status(409).json({ success:false, error:'Nombre de usuario ya existe' });
    }
    updates.username = username;
  }
  if (full_name !== undefined) updates.full_name = full_name;
  if (role !== undefined) {
    if (!ROLES.includes(role)) return res.status(400).json({ success:false, error:'Rol invalido. Use: ' + ROLES.join(', ') });
    updates.role = role;
  }
  if (email !== undefined) updates.email = email;
  if (active !== undefined) updates.active = active;
  if (password) updates.password_hash = bcrypt.hashSync(password, 10);
  
  db.get('users').find({ id }).assign(updates).write();
  res.json({ success:true });
});

router.delete('/:id', authenticate, authorize('admin'), (req, res) => {
  const db = req.app.locals.db;
  const id = Number(req.params.id);
  const existing = db.get('users').find({ id }).value();
  if (!existing) return res.status(404).json({ success:false, error:'Usuario no encontrado' });
  if (id === 1) return res.status(400).json({ success:false, error:'No se puede eliminar el usuario administrador principal' });
  db.get('users').find({ id }).assign({ active:0 }).write();
  res.json({ success:true });
});

module.exports = router;
