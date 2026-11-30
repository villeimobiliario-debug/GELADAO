-- GELADAO: excluir vendas finalizadas e vendas de teste da operacao.
-- Exclusao logica auditavel: mantem registro cancelado e movimentos de estoque,
-- remove dos indicadores e permite ocultar do historico operacional.
-- Vendas fiadas sem recebimentos podem ser excluidas com limpeza do debito;
-- vendas com recebimentos fiados vinculados sao BLOQUEADAS.
-- Exclusao de muitas vendas ocorre em uma transacao: tudo ou nada.
CREATE OR REPLACE FUNCTION public.exclude_test_orders(p_orders jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
 v_actor uuid := auth.uid();
 v_count integer;
 v_item jsonb;
 v_id uuid;
 v_expected integer;
 v_seen uuid[] := ARRAY[]::uuid[];
 v_order public.orders%rowtype;
BEGIN
 IF v_actor IS NULL OR NOT private.is_admin() THEN
  RAISE EXCEPTION 'Somente o administrador pode excluir vendas'
   USING ERRCODE='42501';
 END IF;
 IF p_orders IS NULL OR jsonb_typeof(p_orders)<>'array' THEN
  RAISE EXCEPTION 'Envie uma lista de vendas válida';
 END IF;
 v_count := jsonb_array_length(p_orders);
 IF v_count<1 OR v_count>100 THEN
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
   RAISE EXCEPTION 'Uma mesma venda foi selecionada mais de uma vez';
  END IF;
  v_seen := array_append(v_seen,v_id);

  SELECT * INTO v_order FROM public.orders WHERE id=v_id FOR UPDATE;
  IF NOT FOUND OR v_order.status<>'active' THEN
   RAISE EXCEPTION 'Venda inexistente ou já excluída';
  END IF;
  IF v_order.version<>v_expected THEN
   RAISE EXCEPTION 'Venda #% foi alterada. Atualize o histórico',v_order.order_number;
  END IF;

  IF EXISTS(
   SELECT 1
   FROM public.credit_sales cs
   JOIN public.credit_receipt_allocations cra ON cra.credit_sale_id=cs.id
   WHERE cs.order_id=v_id
  ) THEN
   RAISE EXCEPTION
    'Venda #% tem recebimento fiado vinculado. Não é possível excluir sem conciliação do recebimento',
    v_order.order_number;
  END IF;

  -- O fiado sem recebimentos deixa de compor saldo devedor.
  DELETE FROM public.credit_sales WHERE order_id=v_id;

  -- Reutiliza lógica auditada de cancelamento: estoque, status e evento.
  PERFORM public.cancel_order(v_id,v_expected);

  INSERT INTO public.order_events(order_id,event_type,before_data,after_data,actor)
   VALUES(
    v_id,'excluida_do_historico',
    jsonb_build_object('order_number',v_order.order_number,'status','active','payment_method',v_order.payment_method,'total',v_order.total),
    jsonb_build_object('status','cancelled','action','exclusao_administrativa','external_refund','manual_when_applicable'),
    v_actor
   );
 END LOOP;
 RETURN v_count;
END
$function$;

REVOKE ALL ON FUNCTION public.exclude_test_orders(jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.exclude_test_orders(jsonb) TO authenticated;
