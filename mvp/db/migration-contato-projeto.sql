-- Contato para interessados no projeto (18 dez 2026): quem só consulta
-- projetos (ex.: quer aprender bordado) precisa de um canal com o dono.
-- Campo opcional, preenchido pelo dono (e-mail, telefone/WhatsApp ou
-- como prefere ser procurado); exibido na consulta e no detalhe.
ALTER TABLE projetos ADD COLUMN IF NOT EXISTS contato_interessados TEXT;
