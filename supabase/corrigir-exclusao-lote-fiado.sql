-- GELADAO - corrigir a exclusao em lote quando existe fiado ja recebido.
-- Nao apaga nenhum pedido ao instalar a migration. A exclusao so acontece
-- quando um administrador chama a RPC na tela do historico.
--
-- Nova funcao retorna quais pedidos foram protegidos e processa os demais.
-- A RPC legada e mantida como adaptador para o frontend ja publicado.
CREATE OR REPLACE FUNCTION public.exclude_test_orders_safe(p_orders jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
 v_actor uuid := auth.uid();
 v_requested int;
 v_item jsonb;
 v_id uuid;
 v_expected int;
 v_seen uuid[] := ARRAY[]::uuid[];
 v_order public.orders%rowtype;
 v_excluded int := 0;
 v_blocked jsonb := '[]'::jsonb;
BEGIN
 IF v_actor IS NULL OR NOT private.is_admin() THEN
  RAISE EXCEPTION 'Somente o administrador pode excluir vendas'
   USING ERRCODE='42501';
 END IF;
 IF p_orders IS NULL OR jsonb_typeof(p_orders)<>'array' THEN
  RAISE EXCEPTION 'Envie uma lista de vendas válida';
 END IF;
 v_requested := jsonb_array_length(p_orders);
 IF v_requested<1 OR v_requested>100 THEN
  RAISE EXCEPTION 'Selecione entre 1 e 100 vendas por operação';
 END IF;

 FOR v_item IN SELECT value FROM jsonb_array_elements(p_orders) LOOP
  IF jsonb_typeof(v_item)<>'object'
    OR jsonb_typeof(v_item->'id')<>'string'
    OR jsonb_typeof(v_item->'version')<>'number' THEN
   RAISE EXCEPTION 'Identificação ou versão inválida da venda';
  END IF;
  BEGIN
   v_id := (v_item->>'id')::uuid;
   v_expected := (v_item->>'version')::integer;
  EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
   RAISE EXCEPTION 'Identificação ou versão inválida da venda';
  END;
  IF v_id = ANY(v_seen) THEN
   RAISE EXCEPTION 'Venda selecionada mais de uma vez';
  END IF;
  v_seen := array_append(v_seen,v_id);

  SELECT * INTO v_order FROM public.orders WHERE id=v_id FOR UPDATE;
  IF NOT FOUND OR v_order.status<>'active' THEN
   RAISE EXCEPTION 'Venda inexistente ou já excluída';
  END IF;
  IF v_order.version<>v_expected THEN
   RAISE EXCEPTION 'Venda #% foi alterada. Atualize o histórico',v_order.order_number;
  END IF;

  -- Bloqueia possiveis concorrencias com o recebimento de fiado.
  PERFORM 1 FROM public.credit_sales cs WHERE cs.order_id=v_id FOR UPDATE;
  IF EXISTS(
   SELECT 1
   FROM public.credit_sales cs
   JOIN public.credit_receipt_allocations cra ON cra.credit_sale_id=cs.id
   WHERE cs.order_id=v_id
  ) THEN
   v_blocked := v_blocked || jsonb_build_array(jsonb_build_object(
    'order_number',v_order.order_number,
    'reason','recebimento_fiado'
   ));
   CONTINUE; -- protege o fiado, mas nao interrompe as demais exclusoes
  END IF;

  -- Venda fiada SEM recebimentos: remover o saldo, depois cancelar.
  DELETE FROM public.credit_sales WHERE order_id=v_id;

  -- O cancelamento existente devolve estoque e preserva trilha auditavel.
  PERFORM public.cancel_order(v_id,v_expected);
  INSERT INTO public.order_events(order_id,event_type,before_data,after_data,actor)
   VALUES(
    v_id,'excluida_do_historico',
    jsonb_build_object(
      'order_number',v_order.order_number,
      'status','active',
      'payment_method',v_order.payment_method,
      'total',v_order.total
    ),
    jsonb_build_object(
      'status','cancelled',
      'action','exclusao_administrativa',
      'external_refund','manual_when_applicable'
    ),
    v_actor
   );
  v_excluded := v_excluded+1;
 END LOOP;
 RETURN jsonb_build_object(
  'requested_count',v_requested,
  'excluded_count',v_excluded,
  'blocked_count',jsonb_array_length(v_blocked),
  'blocked',v_blocked
 );
END
$function$;

-- Compatibilidade imediata: a interface antiga tambem deixa de abortar
-- um lote inteiro por causa de um unico fiado protegido.
CREATE OR REPLACE FUNCTION public.exclude_test_orders(p_orders jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE v_result jsonb;
BEGIN
 v_result := public.exclude_test_orders_safe(p_orders);
 RETURN (v_result->>'excluded_count')::integer;
END
$function$;

REVOKE ALL ON FUNCTION public.exclude_test_orders_safe(jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.exclude_test_orders_safe(jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.exclude_test_orders(jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.exclude_test_orders(jsonb) TO authenticated;
