// Arma la app con una BD en memoria (doble de prueba tipo FAKE): misma API de lowdb,
// sin tocar el disco, así cada prueba arranca limpia y es independiente.
const Memory = require('lowdb/adapters/Memory');
const request = require('supertest');
const bcrypt = require('bcryptjs');
const { initDatabase, seedDatabase } = require('../../database/migrate');
const { createApp } = require('../../server/app');

function crearAppDePrueba() {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  const db = initDatabase(new Memory());
  seedDatabase(db); // instalación limpia: usuario admin + configuración
  db.get('users').push({
    id: 2, username: 'vendedor', full_name: 'Vendedor', role: 'seller', active: 1,
    password_hash: bcrypt.hashSync('vendedor123', 4),
  }).write();
  db.get('customers').push({ id: 1, full_name: 'Consumidor Final', client_type: 'unitario', active: 1 }).write();
  db.get('products').push({
    id: 1, brand: 'LOGITECH', model: 'M280', sku: 'TECH-M280', sale_price: 10000, stock: 5, min_stock: 1, active: 1,
  }).write();
  db.set('_sequences.users', 3).set('_sequences.customers', 2).set('_sequences.products', 2).write();
  return { app: createApp(db), db };
}

async function login(app, username, password) {
  const res = await request(app).post('/api/auth/login').send({ username, password });
  return res.body.token;
}

module.exports = { crearAppDePrueba, login };
