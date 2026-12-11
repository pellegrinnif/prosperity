-- Dados de exemplo do MVP da Plataforma Prosperidade.
-- Baseados na planilha dadosBaseDashBoard (projetos de São José do Rio Preto).
-- Rode com: psql -d prosperidade -f db/seed.sql
-- Senha de TODOS os usuários de exemplo: prosperidade123
-- (o hash abaixo foi gerado com bcryptjs a partir dessa senha).

BEGIN;

-- Hash bcrypt da senha "prosperidade123" (o mesmo para os 3 usuários).
-- Gerado com: node -e "console.log(require('bcryptjs').hashSync('prosperidade123', 10))"

INSERT INTO usuarios (id, nome, email, telefone, senha_hash, localizacao_texto, latitude, longitude,
  habilidades, competencias, recursos, habilidades_norm, competencias_norm, recursos_norm)
VALUES
  (1, 'Fernando Pelegrini', 'fernando@projetoprosperidade.org', '(17) 99999-0001',
   '$2a$10$22/wHhmzfkNsvNVecrKZcOHtnScZkpp/m8j5KmKR3/8VtO8sdkdPW',
   'Centro, São José do Rio Preto', -20.8115, -49.3755,
   ARRAY['pintor','pedreiro'], ARRAY['pintura','alvenaria'], ARRAY['ferramentas','pincéis'],
   ARRAY['pintor','pedreiro'], ARRAY['pinturo','alvenario'], ARRAY['ferramento','pincei']),
  (2, 'Marina Silva', 'marina@exemplo.org', NULL,
   '$2a$10$22/wHhmzfkNsvNVecrKZcOHtnScZkpp/m8j5KmKR3/8VtO8sdkdPW',
   'São José do Rio Preto', -20.8130, -49.3780,
   ARRAY['cozinheira','auxiliar de cozinha'], ARRAY['culinária'], ARRAY['panelas','fogão'],
   ARRAY['cozinheiro','auxiliar de cozinha'], ARRAY['culinario'], ARRAY['panelo','fogao']),
  (3, 'Ana Souza', 'ana@exemplo.org', NULL,
   '$2a$10$22/wHhmzfkNsvNVecrKZcOHtnScZkpp/m8j5KmKR3/8VtO8sdkdPW',
   'São José do Rio Preto', -20.8125, -49.3765,
   ARRAY['bióloga','jardineira'], ARRAY['botânica'], ARRAY['sementes','ferramentas de jardinagem'],
   ARRAY['biologo','jardineiro'], ARRAY['botanico'], ARRAY['semente','ferramentas de jardinagem']);

-- Consentimentos LGPD de cada usuário de exemplo.
INSERT INTO consentimentos_lgpd (usuario_id, tipo_consentimento, aceito, ip_registro, versao_politica)
SELECT u.id, c.tipo, c.aceito, '127.0.0.1', '1.0'
FROM usuarios u
CROSS JOIN (VALUES
  ('termo_uso', TRUE),
  ('localizacao', TRUE),
  ('match_automatizado', TRUE),
  ('emails_notificacoes', TRUE),
  ('compartilhamento_terceiros', FALSE)
) AS c(tipo, aceito)
WHERE u.id IN (1, 2, 3);

INSERT INTO projetos (id, titulo, descricao, dono_id, localizacao_texto, latitude, longitude,
  habilidades_necessarias, recursos_necessarios,
  habilidades_necessarias_norm, recursos_necessarios_norm)
VALUES
  (123, 'revitalizar a cidade', 'Projeto para revitalizar espaços comunitários', 1,
   'São José do Rio Preto', -20.8120, -49.3760,
   ARRAY['pintores','jardineiros','pedreiros','carpinteiros'],
   ARRAY['madeira','caibros','tintas','cimento','areia'],
   ARRAY['pintor','jardineiro','pedreiro','carpinteiro'],
   ARRAY['madeiro','caibro','tinto','cimento','areio']),
  (102, 'feijoada comunitária', 'Levantar fundos para atender comunidade de pessoas sem teto', 2,
   'São José do Rio Preto', -20.8150, -49.3800,
   ARRAY['cozinheiros','auxiliares de cozinha','nutricionista','fiscal sanitário'],
   ARRAY['panelas','fogão','ingredientes'],
   ARRAY['cozinheiro','auxiliares de cozinha','nutricionisto','fiscal sanitario'],
   ARRAY['panelo','fogao','ingrediente']),
  (205, 'horta comunitária', 'Revitalizar espaços comunitários, públicos e privados, com o objetivo de fomentar o cultivo de verduras, hortaliças e legumes', 3,
   'São José do Rio Preto', -20.8200, -49.3850,
   ARRAY['biólogo','botânico','agrônomo'],
   ARRAY['sementes','adubo','ferramentas'],
   ARRAY['biologo','botanico','agronomo'],
   ARRAY['semente','adubo','ferramento']);

-- Ana (3) participa do projeto 123, aprovada por Fernando (1).
INSERT INTO participacoes (projeto_id, usuario_id, status, data_aprovacao, aprovado_por_id)
VALUES (123, 3, 'aprovado', now(), 1);

-- Uma conquista no projeto 123, registrada por Fernando.
INSERT INTO conquistas (projeto_id, descricao, usuario_registro_id, modo_registro)
VALUES (123, 'Primeira ação: mutirão de limpeza da praça concluído com 12 voluntários.', 1, 'texto');

-- Duas mensagens de chat no projeto 123.
INSERT INTO chat_mensagens (projeto_id, usuario_id, conteudo, tipo_midia)
VALUES
  (123, 1, 'Bem-vindos ao projeto!', 'texto'),
  (123, 3, 'Posso ajudar com a jardinagem no sábado.', 'texto');

-- Uma denúncia anônima de exemplo no projeto 123.
INSERT INTO denuncias (projeto_id, denunciante_id, descricao, anonima, status)
VALUES (123, NULL, 'Denúncia de exemplo (dado de teste do seed).', TRUE, 'aberta');

-- Ajusta as sequences para continuarem depois dos IDs fixos.
SELECT setval('usuarios_id_seq', (SELECT MAX(id) FROM usuarios));
SELECT setval('projetos_id_seq', (SELECT MAX(id) FROM projetos));
SELECT setval('consentimentos_lgpd_id_seq', (SELECT MAX(id) FROM consentimentos_lgpd));
SELECT setval('participacoes_id_seq', (SELECT MAX(id) FROM participacoes));
SELECT setval('conquistas_id_seq', (SELECT MAX(id) FROM conquistas));
SELECT setval('chat_mensagens_id_seq', (SELECT MAX(id) FROM chat_mensagens));
SELECT setval('denuncias_id_seq', (SELECT MAX(id) FROM denuncias));

COMMIT;
