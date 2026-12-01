-- GELADÃO · nome e figurinha personalizáveis em categorias.
-- Migração apenas estrutural: não modifica vínculos com produtos ou vendas.
DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='categories' AND column_name='icon'
  ) THEN
    ALTER TABLE public.categories ADD COLUMN icon text NOT NULL DEFAULT '📦';

    -- Preserve the pictograms that existing category cards already displayed.
    UPDATE public.categories
       SET icon = CASE
         WHEN lower(name) LIKE '%cerveja%' THEN '🍺'
         WHEN lower(name) LIKE '%refrigerante%' OR lower(name) LIKE '%suco%' THEN '🥤'
         WHEN lower(name) LIKE '%água%' OR lower(name) LIKE '%agua%' THEN '💧'
         WHEN lower(name) LIKE '%energétic%' OR lower(name) LIKE '%energetic%' THEN '⚡'
         WHEN lower(name) LIKE '%gelo%' THEN '🧊'
         WHEN lower(name) LIKE '%carvão%' OR lower(name) LIKE '%carvao%' THEN '🔥'
         ELSE '📦'
       END;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.categories'::regclass AND conname='categories_icon_check'
  ) THEN
    ALTER TABLE public.categories
      ADD CONSTRAINT categories_icon_check
      CHECK (char_length(btrim(icon)) BETWEEN 1 AND 24);
  END IF;
END
$migration$;

COMMENT ON COLUMN public.categories.icon IS
  'Ícone/emoji personalizável exibido no cartão da categoria do PDV GELADÃO.';

-- Políticas RLS existentes já restringem INSERT/UPDATE a private.is_admin().
