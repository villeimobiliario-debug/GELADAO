-- GELADAO: distinguir chaves Pix de telefone (formato internacional +55) das chaves CPF.
-- A mudanca nao altera o numero salvo; o QR Code usa o tipo escolhido.
-- O valor auto preserva compatibilidade com configuracoes anteriores.
ALTER TABLE public.app_settings
 ADD COLUMN IF NOT EXISTS pix_key_type text NOT NULL DEFAULT 'auto'
 CHECK (pix_key_type IN ('auto','phone','cpf','cnpj','email','random'));
