// Servidor do MVP da Plataforma Prosperidade.
// Serve o frontend (public/) na raiz e a API em /api.
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const authRoutes = require('./routes/auth');
const usersRoutes = require('./routes/users');
const projectsRoutes = require('./routes/projects');
const lgpdRoutes = require('./routes/lgpd');
const reportsRoutes = require('./routes/reports');
const extrairRoutes = require('./routes/extrair');
const transcreverRoutes = require('./routes/transcrever');
const publicoRoutes = require('./routes/publico');
const enderecoRoutes = require('./routes/endereco');
const notificacoesRoutes = require('./routes/notificacoes');
const ttsRoutes = require('./routes/tts');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Saúde da API.
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.use('/api/auth', authRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/projects', projectsRoutes);
app.use('/api/lgpd', lgpdRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/extrair', extrairRoutes);
app.use('/api/transcrever', transcreverRoutes);
app.use('/api/publico', publicoRoutes);
app.use('/api/endereco', enderecoRoutes);
app.use('/api/notificacoes', notificacoesRoutes);
app.use('/api/tts', ttsRoutes);

// Imagens dos projetos (upload local; ver routes/projects.js).
const pastaUploads = path.join(__dirname, '..', 'uploads');
fs.mkdirSync(pastaUploads, { recursive: true });
app.use('/uploads', express.static(pastaUploads));

// Frontend estático.
app.use(express.static(path.join(__dirname, '..', 'public')));

// Tratamento global de erros em JSON.
app.use((err, req, res, next) => {
  console.error('[server]', err.message);
  res.status(500).json({ erro: 'Erro interno do servidor.' });
});

app.listen(PORT, () => {
  console.log(`Plataforma Prosperidade rodando em http://localhost:${PORT}`);
});
