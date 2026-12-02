/**
 * Flux POS - Base de datos con lowdb (JSON puro)
 * Sin compilacion de C++ - funciona en cualquier Windows
 */

const low = require('lowdb');
const SafeFileSync = require('./safe-file-sync');
const bcrypt = require('bcryptjs');
const path = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'fluxpos.json');
const INSTALL_TYPE = process.env.INSTALL_TYPE || 'clean';

function initDatabase() {
  const adapter = new SafeFileSync(DB_PATH);
  const db = low(adapter);
  db.defaults({
    users: [], customers: [], suppliers: [], products: [],
    invoices: [], invoice_lines: [], accounts_receivable: [],
    ar_payments: [], purchase_orders: [], returns: [],
    cash_turns: [], cash_movements: [], stock_movements: [],
    config: {},
    _sequences: { users:1,customers:1,suppliers:1,products:1,invoices:1,ar:1,purchases:1,returns:1,turns:1,movements:1,ar_payments:1,invoice_lines:1,cash_movements:1 }
  }).write();
  repairSequences(db);
  return db;
}

function nextId(db, table) {
  const current = db.get('_sequences.' + table).value() || 1;
  db.set('_sequences.' + table, current + 1).write();
  return current;
}

function repairSequences(db) {
  const sequenceTables = {
    users: 'users',
    customers: 'customers',
    suppliers: 'suppliers',
    products: 'products',
    invoices: 'invoices',
    ar: 'accounts_receivable',
    purchases: 'purchase_orders',
    returns: 'returns',
    turns: 'cash_turns',
    movements: 'stock_movements',
    ar_payments: 'ar_payments',
    invoice_lines: 'invoice_lines',
    cash_movements: 'cash_movements',
  };

  Object.entries(sequenceTables).forEach(([seqKey, table]) => {
    const rows = db.get(table).value() || [];
    const maxId = rows.reduce((max, row) => {
      const id = Number(row && row.id);
      return Number.isFinite(id) && id > max ? id : max;
    }, 0);
    const current = Number(db.get('_sequences.' + seqKey).value()) || 1;
    if (current <= maxId) db.set('_sequences.' + seqKey, maxId + 1).write();
  });
}

function seedDatabase(db) {
  if (db.get('users').size().value() > 0) { 
    repairSequences(db);
    console.log('DB ya inicializada'); 
    return; 
  }
  
  console.log('Inicializando base de datos...');
  console.log('Tipo de instalacion:', INSTALL_TYPE);

  // Usuario admin basico siempre se crea
  db.set('users', [
    { id:1, username:'admin', full_name:'Administrador', password_hash:bcrypt.hashSync('admin123',10), role:'admin', email:'admin@fluxpos.com', active:1, created_at:new Date().toISOString(), last_login:null },
  ]).write();
  db.set('_sequences.users', 2).write();

  db.set('config', {
    company_name:'Mi Negocio', pos_name:'Flux POS MODULAR',
    nit:'000000000-0', address:'Ciudad, Colombia',
    phone:'+57 300 000 0000', email:'email@ejemplo.com', city:'Ciudad',
    iva_rate:'19', iva_enabled:true, currency:'COP',
    tax_authority:'DIAN', tax_authority_custom:'', backup_dir:'',
    backup_enabled:true, backup_trigger:'on_sale', backup_retention_days:30,
    margin_default:'30', margin_unitario:'30', margin_mayorista:'15',
    min_stock_alert:'5', invoice_prefix:'FAC', invoice_sequence:'1',
    dian_environment:'test', dian_software_id:'', dian_technical_key:'',
    thermal_printer:'false', logo:'',
    developer:'James Quintero Mosquera', support_email:'jamesquinteromosquera02@gmail.com', support_phone:'+57 3150660675', website:'',
  }).write();

  // Si es modo demo, agregar datos de ejemplo
  if (INSTALL_TYPE === 'demo') {
    console.log('Modo DEMO - Agregando datos de prueba...');
    
    // Cambiar la moneda base a USD para el entorno de pruebas
    db.set('config.currency', 'USD').write();
    
    db.set('users', [
      { id:1, username:'admin', full_name:'Administrador', password_hash:bcrypt.hashSync('admin123',10), role:'admin', email:'admin@fluxpos.com', active:1, created_at:new Date().toISOString(), last_login:null },
      { id:2, username:'vendedor', full_name:'Vendedor Demo', password_hash:bcrypt.hashSync('vendedor123',10), role:'seller', email:null, active:1, created_at:new Date().toISOString(), last_login:null },
    ]).write();
    db.set('_sequences.users', 3).write();

    db.set('suppliers', [
      { id:1, name:'Distribuciones Andinas SAS', country:'Colombia', currency:'COP', warranty_months:6, active:1, created_at:new Date().toISOString() },
      { id:2, name:'Proveedora Nacional LTDA', country:'Colombia', currency:'COP', warranty_months:3, active:1, created_at:new Date().toISOString() },
    ]).write();

    db.set('customers', [
      { id:1, doc_type:'CC', doc_number:'00000000', full_name:'Consumidor Final', phone:'-', city:'Ciudad', tax_regime:'simplificado', client_type:'unitario', credit_limit:0, credit_days:0, active:1, created_at:new Date().toISOString() },
      { id:2, doc_type:'NIT', doc_number:'900123456-1', full_name:'TechReparaciones SAS', phone:'+57 300 123 4567', city:'Ciudad', tax_regime:'comun', client_type:'mayorista', credit_limit:5000000, credit_days:30, active:1, created_at:new Date().toISOString() },
      { id:3, doc_type:'CC', doc_number:'12345678', full_name:'Juan Perez', phone:'+57 310 987 6543', city:'Ciudad', tax_regime:'simplificado', client_type:'unitario', credit_limit:0, credit_days:0, active:1, created_at:new Date().toISOString() },
    ]).write();
    db.set('_sequences.customers', 4).write();

    const M=1.40;
    const cs = (c) => c * M;
    const prods = [
      ['TECNOLOGIA','LOGITECH','Mouse Inalambrico M280','Perifericos PC','TECH-M280','M280','STD',8.50,35],
      ['TECNOLOGIA','GENERICA','Cable HDMI 2M','Accesorios TV/PC','TECH-HDMI2','HDMI2','STD',2.10,80],
      ['ROPA','BASICA','Camiseta Unisex M','Algodon, Color Negro','ROP-CAM-M','CAMM','STD',4.00,50],
      ['ROPA','BASICA','Jean Azul 32','Denim clasico','ROP-JEAN32','J32','STD',12.00,30],
      ['HOGAR','LUMINA','Bombillo LED 9W','Luz fria','HOG-LED9','LED9','STD',1.40,120],
      ['HOGAR','LUMINA','Extensor 3 Tomas','Cable 3 metros','HOG-EXT3','EXT3','STD',3.80,40],
      ['ALIMENTOS','CAFETERIA','Cafe Molido 500g','Consumo cafetero','ALI-CAF500','CAF500','STD',3.20,60],
      ['ALIMENTOS','SNACK','Galletas Integrales','Paquete 12 und','ALI-GAL12','GAL12','STD',1.10,90],
      ['SERVICIO','TALLER','Mano de Obra Basica','Servicio tecnico general','SRV-MOB','MOB','STD',6.00,999],
      ['SERVICIO','TALLER','Diagnostico Equipo','Revision inicial','SRV-DIAG','DIAG','STD',4.50,999],
      ['FERRETERIA','TOOLPRO','Destornillador Phillips','Punta magnetica','FER-DES-PH','DESPH','STD',2.70,55],
      ['FERRETERIA','TOOLPRO','Cinta Aislante Negra','Rollo 18mm','FER-CIN-18','CIN18','STD',0.95,110],
    ];

    const products = prods.map(([type,brand,model,compat,sku,extId,quality,costUsd,stock],i) => ({
      id:i+1, product_type:type, brand, model, compatible_models:compat,
      sku, external_id:extId, quality, color:'Negro',
      cost:costUsd, sale_price:cs(costUsd),
      min_sale_price:cs(costUsd)*0.9, stock, min_stock:5,
      warranty_months:3, supplier_id:1, active:1,
      created_at:new Date().toISOString(), updated_at:new Date().toISOString(),
    }));

    db.set('products', products).write();
    db.set('_sequences.products', products.length+1).write();
    
    console.log('Modo DEMO: ' + products.length + ' productos agregados');
  } else {
    console.log('Modo LIMPIO - Solo usuario admin creado (sin datos de demo)');
  }

  repairSequences(db);
}

module.exports = { initDatabase, seedDatabase, nextId, repairSequences };
