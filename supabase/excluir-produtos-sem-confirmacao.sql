-- GELADAO: excluir (arquivar) e restaurar produtos, com um clique.
-- Nao remove registros de pedidos, historico ou movimentacoes de estoque.
-- Apenas administradores autorizados podem atualizar a disponibilidade.
CREATE OR REPLACE FUNCTION public.set_product_active(p_product_id uuid, p_active boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT private.is_admin() THEN
  RAISE EXCEPTION 'Somente o administrador pode excluir ou restaurar produtos'
   USING ERRCODE = '42501';
 END IF;

 IF p_product_id IS NULL OR p_active IS NULL THEN
  RAISE EXCEPTION 'Informe o produto e a ação desejada';
 END IF;

 UPDATE public.products
    SET active = p_active
  WHERE id = p_product_id
    AND active IS DISTINCT FROM p_active;

 IF NOT FOUND AND NOT EXISTS(
  SELECT 1 FROM public.products
   WHERE id=p_product_id AND active=p_active
 ) THEN
  RAISE EXCEPTION 'Produto não encontrado';
 END IF;
END
$function$;

REVOKE ALL ON FUNCTION public.set_product_active(uuid,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_product_active(uuid,boolean) TO authenticated;
