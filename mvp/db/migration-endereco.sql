-- Migração endereço com mapa (13 dez 2026).
--
-- Endereço com autocomplete (OpenStreetMap/Nominatim) e mapa (Leaflet),
-- pedido do Fernando: digitar o endereço, escolher da lista de locais
-- correspondentes, ver o ponto no mapa e poder ajustar o pino.
-- Latitude/longitude e localizacao_texto já existiam (match por raio de
-- 1 km); esta migração só acrescenta o endereço estruturado:
--   usuarios.endereco_texto, usuarios.bairro, usuarios.cidade, usuarios.uf
--   projetos.endereco_texto, projetos.bairro, projetos.cidade, projetos.uf
-- O panorama da página de rosto passa a contar cidades/estados por
-- cidade/uf estruturados quando existirem (o texto livre continua como
-- reserva para cadastros antigos).
--
-- PRIVACIDADE: endereco_texto da pessoa nunca é público; a vitrine e o
-- panorama só mostram bairro/cidade/UF agregados. O endereço exato do
-- projeto só volta para o dono (edição); listas públicas não o expõem.
--
-- Rode depois de db/schema.sql (e das migrações anteriores, se já rodou):
--   psql -d prosperidade_mvp -f db/migration-endereco.sql
-- É idempotente: pode rodar mais de uma vez sem duplicar nem apagar dados.
-- Sem esta migração, o aplicativo continua funcionando: grava só
-- localizacao_texto + latitude/longitude, como antes (o autocomplete e o
-- mapa funcionam na tela do mesmo jeito; cidade/UF só não ficam guardados
-- de forma estruturada).

BEGIN;

ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS endereco_texto TEXT;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS bairro VARCHAR(120);
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS cidade VARCHAR(120);
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS uf CHAR(2);
ALTER TABLE projetos ADD COLUMN IF NOT EXISTS endereco_texto TEXT;
ALTER TABLE projetos ADD COLUMN IF NOT EXISTS bairro VARCHAR(120);
ALTER TABLE projetos ADD COLUMN IF NOT EXISTS cidade VARCHAR(120);
ALTER TABLE projetos ADD COLUMN IF NOT EXISTS uf CHAR(2);

COMMIT;
