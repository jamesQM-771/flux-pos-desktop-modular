const jwt = require('jsonwebtoken');
const JWT_SECRET = process.env.JWT_SECRET || 'flux_pos_secret_2024';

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

module.exports = { authenticate, authorize, JWT_SECRET };
