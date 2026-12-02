// Codificación defensiva (B4) y defectos DEF-05..DEF-07 (C7). Integración auth middleware + rutas + BD fake.
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { crearAppDePrueba, login } = require('../helpers/test-app');

let app;
let db;

beforeEach(() => {
  ({ app, db } = crearAppDePrueba());
});

afterEach(() => jest.restoreAllMocks());

describe('DEF-05: secreto JWT fijo en el código', () => {
  test('un token firmado con el secreto que estaba en el código es rechazado', async () => {
    const forjado = jwt.sign({ id: 1, username: 'admin', role: 'admin' }, 'flux_pos_secret_2024');
    const res = await request(app).get('/api/users').set('Authorization', 'Bearer ' + forjado);
    expect(res.status).toBe(401);
  });
});

describe('DEF-06: cambio de contraseña sin validar', () => {
  test.each([
    ['vacía', ''],
    ['ausente', undefined],
    ['de 5 caracteres (límite inferior - 1)', '12345'],
  ])('rechaza una contraseña nueva %s con 400', async (_caso, nueva) => {
    const token = await login(app, 'admin', 'admin123');
    const res = await request(app)
      .post('/api/auth/change-password')
      .set('Authorization', 'Bearer ' + token)
      .send({ current_password: 'admin123', new_password: nueva });
    expect(res.status).toBe(400);
  });

  test('acepta una contraseña de 6 caracteres (límite) y permite entrar con ella', async () => {
    const token = await login(app, 'admin', 'admin123');
    await request(app)
      .post('/api/auth/change-password')
      .set('Authorization', 'Bearer ' + token)
      .send({ current_password: 'admin123', new_password: '123456' });
    expect(await login(app, 'admin', '123456')).toEqual(expect.any(String));
  });
});

describe('DEF-07: alta de usuarios sin validar rol', () => {
  test('rechaza un rol que no existe en el sistema', async () => {
    const token = await login(app, 'admin', 'admin123');
    const res = await request(app)
      .post('/api/users')
      .set('Authorization', 'Bearer ' + token)
      .send({ username: 'x', full_name: 'X', password: 'segura1', role: 'superadmin' });
    expect(res.status).toBe(400);
    expect(db.get('users').find({ username: 'x' }).value()).toBeUndefined();
  });

  test('crea un vendedor válido', async () => {
    const token = await login(app, 'admin', 'admin123');
    const res = await request(app)
      .post('/api/users')
      .set('Authorization', 'Bearer ' + token)
      .send({ username: 'caja2', full_name: 'Caja Dos', password: 'segura1', role: 'seller' });
    expect(res.status).toBe(201);
  });
});
