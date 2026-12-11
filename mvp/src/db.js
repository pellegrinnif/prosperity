// Conexão com o PostgreSQL (pool único, reutilizado por todas as rotas).
require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    'postgres://postgres:postgres@localhost:5432/prosperidade',
});

pool.on('error', (err) => {
  console.error('[db] Erro inesperado no pool do PostgreSQL:', err.message);
});

module.exports = {
  query: (text, params) => pool.query(text, params),
  pool,
};
