-- Preserve the original launch sequence independently of UUID or product name.
-- Historical rows deliberately keep NULL: the original sequence was not stored.
alter table public.order_items
  add column item_position integer,
  add constraint order_items_position_positive check (item_position > 0),
  add constraint order_items_order_position_unique unique (order_id,item_position);

CREATE OR REPLACE FUNCTION private.save_order_internal(p_data jsonb, p_order_id uuid, p_expected_version integer, p_reconciled_balcao boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_order public.orders%rowtype;
  v_id uuid;
  v_channel text;
  v_method text;
  v_paid boolean;
  v_collect_on_delivery boolean;
  v_collection_amount numeric(12,2);
  v_customer uuid;
  v_name text;
  v_phone text;
  v_fee numeric(12,2);
  v_discount numeric(12,2);
  v_subtotal numeric(12,2) := 0;
  v_cost numeric(12,2) := 0;
  v_line jsonb;
  v_item_position integer;
  v_product public.products%rowtype;
  v_qty numeric(12,3);
  v_unit_price numeric(12,2);
  v_line_total numeric(12,2);
  v_seen uuid[] := array[]::uuid[];
  v_new_products uuid[] := array[]::uuid[];
  v_product_id uuid;
  v_was_existing boolean := p_order_id is not null;
  v_previous jsonb;
  v_paid_at timestamptz;
  v_delivered_at timestamptz;
  v_stage text;
  v_request uuid;
  v_format text;v_factor integer;v_stock_units numeric(12,3);
  v_old_closed integer;v_old_loose numeric(12,3);
  v_new_closed integer;v_new_loose numeric(12,3);v_opened integer;
  v_item_record record;
begin
  if v_actor is null or not private.is_staff() then raise exception 'Acesso não autorizado' using errcode='42501'; end if;
  if jsonb_typeof(p_data) <> 'object' or jsonb_typeof(p_data->'items') <> 'array'
    or jsonb_array_length(p_data->'items') not between 1 and 80 then
    raise exception 'Pedido exige entre 1 e 80 itens'; end if;
  v_channel := p_data->>'channel';
  v_method := coalesce(nullif(p_data->>'payment_method',''), 'nao_informado');
  if v_channel not in ('balcao','delivery') then raise exception 'Canal inválido'; end if;
  if v_method not in ('dinheiro','pix','cartao','misto','conta','nao_informado') then raise exception 'Forma de pagamento inválida'; end if;
  v_paid := coalesce((p_data->>'paid')::boolean,false);
  v_collect_on_delivery := case when v_channel='delivery' then coalesce((p_data->>'collect_on_delivery')::boolean,false) else false end;
  if v_paid and v_collect_on_delivery then raise exception 'Não pode marcar pagamento recebido e receber na entrega ao mesmo tempo'; end if;
  v_collection_amount := case when v_collect_on_delivery then nullif(p_data->>'delivery_collection_amount','')::numeric else null end;
  if v_collection_amount is not null and (v_collection_amount<=0 or v_collection_amount>999999.99) then raise exception 'Valor para receber na entrega inválido'; end if;
  if v_paid and v_method='nao_informado' then raise exception 'Informe a forma de pagamento'; end if;
  v_fee := coalesce((p_data->>'delivery_fee')::numeric,0);
  v_discount := coalesce((p_data->>'discount')::numeric,0);
  if v_fee<0 or v_fee>99999 or v_discount<0 or v_discount>99999 then raise exception 'Valores inválidos'; end if;
  if v_channel='balcao' and v_fee>0 then raise exception 'Taxa de entrega apenas no delivery'; end if;
  v_customer := nullif(p_data->>'customer_id','')::uuid;
  if v_customer is not null and not exists(select 1 from public.customers where id=v_customer and active) then
    raise exception 'Cliente inválido'; end if;
  v_name := nullif(left(trim(coalesce(p_data->>'customer_name','')),160),'');
  v_phone := nullif(left(trim(coalesce(p_data->>'customer_phone','')),60),'');
  v_request := nullif(p_data->>'request_id','')::uuid;
  if p_order_id is null and v_request is not null then
    select id into v_id from public.orders where request_id=v_request;
    if found then return v_id; end if;
  end if;
  if v_was_existing then
    select * into v_order from public.orders where id=p_order_id for update;
    if not found then raise exception 'Pedido não encontrado'; end if;
    if v_order.status='cancelled' then raise exception 'Pedido cancelado não pode ser editado'; end if;
    if p_expected_version is null or p_expected_version<>v_order.version then
      raise exception 'Pedido foi alterado em outra sessão. Atualize a página'; end if;
    if v_channel<>v_order.channel then raise exception 'Canal não pode ser alterado'; end if;
    if p_reconciled_balcao and (v_order.channel<>'balcao' or v_order.payment_method='conta'
      or exists(select 1 from public.credit_sales cs where cs.order_id=v_order.id)) then
      raise exception 'Vendas fiadas devem ser ajustadas na aba Fiados';
    end if;
    v_previous := to_jsonb(v_order);
    v_id := p_order_id;
    v_delivered_at := v_order.delivered_at;
    v_paid_at := v_order.paid_at;
  else
    v_delivered_at := case when v_channel='balcao' then now() else null end;
    v_paid_at := null;
  end if;

  -- Lock all affected products in stable order to keep stock consistent.
  select array_agg(distinct (item->>'product_id')::uuid)
  into v_new_products from jsonb_array_elements(p_data->'items') as item;
  if v_new_products is null then raise exception 'Nenhum produto informado'; end if;
  if exists (select 1 from jsonb_array_elements(p_data->'items') item
    group by item->>'product_id',coalesce(item->>'sale_format','unidade')
    having count(*)>1) then
    raise exception 'Não repita o mesmo produto e apresentação no pedido'; end if;
  perform 1 from public.products p
   where p.id=any(v_new_products) or (v_was_existing and p.id in
   (select i.product_id from public.order_items i where i.order_id=p_order_id))
   order by p.id for update;
  if v_was_existing then
    for v_item_record in
      select i.product_id,i.quantity,i.sale_format,i.units_per_fardo
      from public.order_items i where i.order_id=v_id
      order by i.product_id,i.sale_format
    loop
      update public.products p set
        stock_qty=p.stock_qty+v_item_record.quantity*v_item_record.units_per_fardo,
        closed_fardos=p.closed_fardos+
          case when p.fardo_enabled and v_item_record.sale_format='fardo'
            then v_item_record.quantity::integer else 0 end,
        loose_units=p.loose_units+
          case when v_item_record.sale_format='unidade'
            then v_item_record.quantity else 0 end
      where p.id=v_item_record.product_id and p.track_stock;
    end loop;
    delete from public.order_items where order_id=v_id;
  end if;

  if not v_was_existing then
    insert into public.orders(channel,stage,status,customer_id,customer_name,customer_phone,street,neighborhood,house_number,complement,note,payment_method,payment_status,collect_on_delivery,delivery_collection_amount,delivery_fee,discount,created_by,updated_by,request_id)
    values(v_channel,case when v_channel='balcao' then 'entregues' else 'pedidos' end,'active',v_customer,v_name,v_phone,
      nullif(left(trim(coalesce(p_data->>'street','')),180),''),
      nullif(left(trim(coalesce(p_data->>'neighborhood','')),100),''),
      nullif(left(trim(coalesce(p_data->>'house_number','')),30),''),
      nullif(left(trim(coalesce(p_data->>'complement','')),180),''),
      nullif(left(trim(coalesce(p_data->>'note','')),1000),''),
      v_method,case when v_paid then 'paid' else 'pending' end,v_collect_on_delivery,v_collection_amount,v_fee,v_discount,v_actor,v_actor,v_request)
    returning id into v_id;
  end if;

  for v_line,v_item_position in
    select item.value,item.ordinality::integer
    from jsonb_array_elements(p_data->'items') with ordinality as item(value,ordinality)
    order by item.ordinality
  loop
    v_product_id := (v_line->>'product_id')::uuid;
    select * into v_product from public.products where id=v_product_id;
    if not found or not v_product.active then raise exception 'Produto indisponível'; end if;
    v_qty := (v_line->>'quantity')::numeric;
    if v_qty<=0 or v_qty>100000 or v_qty<>round(v_qty,3) then raise exception 'Quantidade inválida'; end if;
    v_format := coalesce(nullif(v_line->>'sale_format',''),'unidade');
    if v_format not in ('unidade','fardo') then raise exception 'Apresentação inválida'; end if;
    if v_format='fardo' and (not v_product.fardo_enabled or v_qty<>trunc(v_qty)) then
      raise exception 'Fardo inválido para produto %',v_product.name; end if;
    v_factor := case when v_format='fardo' then v_product.units_per_fardo else 1 end;
    v_stock_units := v_qty*v_factor;
    v_unit_price := case when v_format='fardo' then v_product.fardo_sale_price else v_product.sale_price end;
    if v_line ? 'unit_price' and nullif(v_line->>'unit_price','') is not null then
      if v_channel<>'balcao' and not private.is_admin() and (v_line->>'unit_price')::numeric<>v_unit_price then
        raise exception 'Somente administrador pode alterar preço de produto';
      end if;
      v_unit_price := (v_line->>'unit_price')::numeric;
    end if;
    if v_unit_price<0 or v_unit_price>999999 then raise exception 'Preço inválido'; end if;
    v_line_total := round(v_unit_price*v_qty,2);
    if v_product.track_stock then
      -- Estoque negativo é permitido: a venda sempre registra o saldo real.
      -- Mantém limite de segurança contra valores excessivamente negativos.
      if v_product.stock_qty-v_stock_units < -999999 then
        raise exception 'Limite de saldo negativo atingido para %',v_product.name;
      end if;
      v_old_closed:=v_product.closed_fardos;
      v_old_loose:=v_product.loose_units;
      v_new_closed:=v_old_closed;
      v_new_loose:=v_old_loose;
      v_opened:=0;
      if v_product.fardo_enabled then
        if v_format='fardo' then
          -- Fardos vendidos sem saldo geram dívida em fardos fechados.
          v_new_closed:=v_old_closed-v_qty::integer;
        else
          if v_old_loose<v_qty then
            -- Abre somente os fardos disponíveis; o restante vira
            -- saldo negativo de unidades avulsas, sem rejeitar a venda.
            v_opened:=least(greatest(v_old_closed,0),
              ceil((v_qty-v_old_loose)/v_product.units_per_fardo)::integer);
          end if;
          v_new_closed:=v_old_closed-v_opened;
          v_new_loose:=v_old_loose+v_opened*v_product.units_per_fardo-v_qty;
        end if;
        update public.products set
          stock_qty=stock_qty-v_stock_units,
          closed_fardos=v_new_closed,loose_units=v_new_loose
        where id=v_product_id;
      else
        update public.products set
          stock_qty=stock_qty-v_qty,loose_units=loose_units-v_qty
        where id=v_product_id;
        v_new_loose:=v_old_loose-v_qty;
      end if;
      insert into public.stock_movements(
        product_id,order_id,qty_change,reason,actor,qty_before,qty_after,
        closed_fardos_before,closed_fardos_after,loose_units_before,loose_units_after,fardos_opened
      ) values (
        v_product_id,v_id,-v_stock_units,
        case when v_was_existing then 'edicao' else 'venda' end,v_actor,
        v_product.stock_qty,v_product.stock_qty-v_stock_units,
        v_old_closed,v_new_closed,v_old_loose,v_new_loose,v_opened
      );
    end if;
    insert into public.order_items(
      order_id,product_id,product_name,unit,quantity,unit_price,unit_cost,line_total,line_cost,
      sale_format,units_per_fardo,item_position
    ) values (
      v_id,v_product_id,v_product.name,
      case when v_format='fardo' then 'FARDO' else v_product.unit end,
      v_qty,v_unit_price,round(v_product.purchase_price*v_factor,2),
      v_line_total,round(v_product.purchase_price*v_stock_units,2),
      v_format,v_factor,v_item_position
    );
    v_subtotal := v_subtotal+v_line_total;
    v_cost := v_cost+round(v_product.purchase_price*v_stock_units,2);
  end loop;
  if v_discount>v_subtotal+v_fee then raise exception 'Desconto superior ao total'; end if;
  if v_was_existing and v_order.payment_status='paid' and v_paid and round(v_subtotal+v_fee-v_discount,2)<>v_order.total
    and not (coalesce(p_reconciled_balcao,false) and v_channel='balcao') then
    raise exception 'Valor de venda paga foi alterado. Desmarque Recebido, ajuste a venda e confirme o acerto do pagamento';
  end if;
  if v_paid then v_paid_at:=coalesce(v_paid_at,now()); else v_paid_at:=null; end if;
  v_stage := case when v_channel='balcao' or v_delivered_at is not null then
    case when v_paid then 'entregues' else 'aguardando_pagamento' end
    else 'pedidos' end;
  update public.orders set
    customer_id=v_customer,customer_name=v_name,customer_phone=v_phone,
    street=nullif(left(trim(coalesce(p_data->>'street','')),180),''),
    neighborhood=nullif(left(trim(coalesce(p_data->>'neighborhood','')),100),''),
    house_number=nullif(left(trim(coalesce(p_data->>'house_number','')),30),''),
    complement=nullif(left(trim(coalesce(p_data->>'complement','')),180),''),
    note=nullif(left(trim(coalesce(p_data->>'note','')),1000),''),
    payment_method=v_method,payment_status=case when v_paid then 'paid' else 'pending' end,collect_on_delivery=v_collect_on_delivery,delivery_collection_amount=v_collection_amount,
    subtotal=v_subtotal,delivery_fee=v_fee,discount=v_discount,total=v_subtotal+v_fee-v_discount,
    cost_total=v_cost,paid_at=v_paid_at,delivered_at=v_delivered_at,stage=v_stage,
    updated_at=now(),updated_by=v_actor,version=case when v_was_existing then version+1 else version end
    where id=v_id;
  insert into public.order_events(order_id,event_type,before_data,after_data,actor)
    values(v_id,case when v_was_existing then 'editada' else 'criada' end,v_previous,
      (select to_jsonb(o) from public.orders o where id=v_id),v_actor);
  return v_id;
end$function$;

-- Keep the existing internal RPC restricted to its authorized wrappers.
revoke all on function private.save_order_internal(jsonb,uuid,integer,boolean) from public,anon,authenticated,service_role;

-- Store phone displayed on all receipts; editable in Settings.
update public.app_settings
   set store_phone='(85) 99176-0621'
 where id=1;
