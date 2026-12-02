const crypto = require('crypto');
const jwt = require('jsonwebtoken');
// Sin secreto en el código (DEF-05): se toma de .env o se genera uno aleatorio por arranque.
// shortcut: con el secreto aleatorio las sesiones se cierran al reiniciar la app; definir JWT_SECRET en .env para mantenerlas.
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const MIN_PASSWORD_LENGTH = 6;
const ROLES = ['admin', 'warehouse', 'seller'];

function authenticate(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ success: false, error: 'Token requerido' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ success: false, error: 'Token invalido o expirado' });
  }
}

function authorize(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, error: 'Sin permisos' });
    }
    next();
  };
}

module.exports = { authenticate, authorize, JWT_SECRET, MIN_PASSWORD_LENGTH, ROLES };
