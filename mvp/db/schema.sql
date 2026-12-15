-- Schema do MVP da Plataforma Prosperidade (PostgreSQL 14+).
-- Rode com: psql -d prosperidade -f db/schema.sql

CREATE TABLE IF NOT EXISTS usuarios (
  id SERIAL PRIMARY KEY,
  nome VARCHAR(150) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  telefone VARCHAR(30),
  -- NULL para contas criadas só com login Google (15 dez 2026).
  senha_hash VARCHAR(255),
  google_sub VARCHAR(255),
  localizacao_texto VARCHAR(255),
  latitude DECIMAL(10,7),
  longitude DECIMAL(10,7),
  habilidades TEXT[] NOT NULL DEFAULT '{}',
  competencias TEXT[] NOT NULL DEFAULT '{}',
  recursos TEXT[] NOT NULL DEFAULT '{}',
  habilidades_norm TEXT[] NOT NULL DEFAULT '{}',
  competencias_norm TEXT[] NOT NULL DEFAULT '{}',
  recursos_norm TEXT[] NOT NULL DEFAULT '{}',
  idioma VARCHAR(5) NOT NULL DEFAULT 'pt-BR',
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS consentimentos_lgpd (
  id SERIAL PRIMARY KEY,
  usuario_id INT NOT NULL REFERENCES usuarios(id),
  tipo_consentimento VARCHAR(50) NOT NULL,
  aceito BOOLEAN NOT NULL,
  data_consentimento TIMESTAMPTZ NOT NULL DEFAULT now(),
  ip_registro VARCHAR(45),
  versao_politica VARCHAR(20) NOT NULL DEFAULT '1.0',
  UNIQUE(usuario_id, tipo_consentimento)
);

CREATE TABLE IF NOT EXISTS projetos (
  id SERIAL PRIMARY KEY,
  titulo VARCHAR(200) NOT NULL,
  descricao TEXT NOT NULL,
  dono_id INT NOT NULL REFERENCES usuarios(id),
  localizacao_texto VARCHAR(255),
  latitude DECIMAL(10,7),
  longitude DECIMAL(10,7),
  habilidades_necessarias TEXT[] NOT NULL DEFAULT '{}',
  recursos_necessarios TEXT[] NOT NULL DEFAULT '{}',
  habilidades_necessarias_norm TEXT[] NOT NULL DEFAULT '{}',
  recursos_necessarios_norm TEXT[] NOT NULL DEFAULT '{}',
  imagem_url VARCHAR(500),
  status VARCHAR(20) NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo','encerrado','suspenso')),
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS conquistas (
  id SERIAL PRIMARY KEY,
  projeto_id INT NOT NULL REFERENCES projetos(id) ON DELETE CASCADE,
  descricao TEXT NOT NULL,
  data_registro TIMESTAMPTZ NOT NULL DEFAULT now(),
  usuario_registro_id INT NOT NULL REFERENCES usuarios(id),
  modo_registro VARCHAR(10) NOT NULL DEFAULT 'texto' CHECK (modo_registro IN ('texto','voz')),
  data_edicao TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS participacoes (
  id SERIAL PRIMARY KEY,
  projeto_id INT NOT NULL REFERENCES projetos(id) ON DELETE CASCADE,
  usuario_id INT NOT NULL REFERENCES usuarios(id),
  status VARCHAR(20) NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','aprovado','recusado')),
  data_solicitacao TIMESTAMPTZ NOT NULL DEFAULT now(),
  data_aprovacao TIMESTAMPTZ,
  aprovado_por_id INT REFERENCES usuarios(id),
  UNIQUE(projeto_id, usuario_id)
);

CREATE TABLE IF NOT EXISTS denuncias (
  id SERIAL PRIMARY KEY,
  projeto_id INT NOT NULL REFERENCES projetos(id),
  denunciante_id INT REFERENCES usuarios(id),
  descricao TEXT NOT NULL,
  anonima BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(20) NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta','em_analise','resolvida','arquivada')),
  data_registro TIMESTAMPTZ NOT NULL DEFAULT now(),
  hash_auditoria VARCHAR(128)
);

CREATE TABLE IF NOT EXISTS chat_mensagens (
  id SERIAL PRIMARY KEY,
  projeto_id INT NOT NULL REFERENCES projetos(id) ON DELETE CASCADE,
  usuario_id INT NOT NULL REFERENCES usuarios(id),
  conteudo TEXT NOT NULL,
  tipo_midia VARCHAR(20) NOT NULL DEFAULT 'texto',
  criptografado BOOLEAN NOT NULL DEFAULT FALSE,
  data_envio TIMESTAMPTZ NOT NULL DEFAULT now(),
  data_exclusao TIMESTAMPTZ
);

-- Tabela criada no MVP, SEM rotas nem telas (fora do escopo do MVP).
CREATE TABLE IF NOT EXISTS avaliacoes_comportamento (
  id SERIAL PRIMARY KEY,
  avaliado_id INT NOT NULL REFERENCES usuarios(id),
  avaliador_id INT NOT NULL REFERENCES usuarios(id),
  projeto_id INT REFERENCES projetos(id),
  descricao TEXT NOT NULL,
  data TIMESTAMPTZ NOT NULL DEFAULT now(),
  visivel_apenas_donos BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS logs_auditoria (
  id SERIAL PRIMARY KEY,
  tabela VARCHAR(100) NOT NULL,
  registro_id INT,
  acao VARCHAR(50) NOT NULL,
  usuario_id INT REFERENCES usuarios(id),
  data TIMESTAMPTZ NOT NULL DEFAULT now(),
  ip VARCHAR(45),
  detalhes TEXT
);

-- Notificações in-app (15 dez 2026; ver db/migration-notificacoes.sql).
CREATE TABLE IF NOT EXISTS notificacoes (
  id SERIAL PRIMARY KEY,
  usuario_id INT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  tipo VARCHAR(40) NOT NULL,
  projeto_id INT REFERENCES projetos(id) ON DELETE CASCADE,
  titulo VARCHAR(200) NOT NULL,
  mensagem TEXT NOT NULL,
  lida BOOLEAN NOT NULL DEFAULT FALSE,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notificacoes_usuario
  ON notificacoes(usuario_id, lida, criado_em DESC);
CREATE INDEX IF NOT EXISTS idx_usuarios_email ON usuarios(email);
CREATE UNIQUE INDEX IF NOT EXISTS idx_usuarios_google_sub ON usuarios(google_sub) WHERE google_sub IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_projetos_dono ON projetos(dono_id);
CREATE INDEX IF NOT EXISTS idx_projetos_status ON projetos(status);
CREATE INDEX IF NOT EXISTS idx_participacoes_projeto_usuario ON participacoes(projeto_id, usuario_id);
CREATE INDEX IF NOT EXISTS idx_chat_projeto_data ON chat_mensagens(projeto_id, data_envio);
CREATE INDEX IF NOT EXISTS idx_consentimentos_usuario ON consentimentos_lgpd(usuario_id);
