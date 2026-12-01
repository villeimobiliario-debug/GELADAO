-- GELADÃO: permitir vender mesmo com saldo zero ou negativo (unidades e fardos).
-- NÃO altera estoques existentes, não registra vendas de teste e não remove RLS.
-- Ordens continuam transacionais, auditáveis, idempotentes e com controle de acesso.
-- As três dimensões (quantidade total, fardos fechados e avulsas) podem
-- assumir valores negativos para representar mercadorias já vendidas,
-- mas ainda não registradas em entradas de estoque.
--
-- REMOVER bloqueio de saldo mínimo, preservando limites absolutos.
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_stock_qty_check;
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_closed_fardos_valid;
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_loose_units_valid;
ALTER TABLE public.products
 ADD CONSTRAINT products_stock_qty_check CHECK (stock_qty BETWEEN -999999 AND 999999),
 ADD CONSTRAINT products_closed_fardos_valid CHECK (closed_fardos BETWEEN -100000 AND 999999),
 ADD CONSTRAINT products_loose_units_valid CHECK (loose_units BETWEEN -999999 AND 999999);

-- O CHECK products_fardo_balance_consistent segue intacto:
-- stock_qty = closed_fardos * units_per_fardo + loose_units.

-- Atualização save_order
CREATE OR REPLACE FUNCTION public.save_order(p_data jsonb, p_order_id uuid DEFAULT NULL::uuid, p_expected_version integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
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

  for v_line in select value from jsonb_array_elements(p_data->'items') loop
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
      if not private.is_admin() and (v_line->>'unit_price')::numeric<>v_unit_price then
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
      sale_format,units_per_fardo
    ) values (
      v_id,v_product_id,v_product.name,
      case when v_format='fardo' then 'FARDO' else v_product.unit end,
      v_qty,v_unit_price,round(v_product.purchase_price*v_factor,2),
      v_line_total,round(v_product.purchase_price*v_stock_units,2),
      v_format,v_factor
    );
    v_subtotal := v_subtotal+v_line_total;
    v_cost := v_cost+round(v_product.purchase_price*v_stock_units,2);
  end loop;
  if v_discount>v_subtotal+v_fee then raise exception 'Desconto superior ao total'; end if;
  if v_was_existing and v_order.payment_status='paid' and v_paid and round(v_subtotal+v_fee-v_discount,2)<>v_order.total then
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
end$function$
;

-- Atualização save_product
CREATE OR REPLACE FUNCTION public.save_product(p_data jsonb, p_product_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v public.products%rowtype; v_id uuid; v_name text; v_category bigint;
 v_cost numeric(16,4); v_price numeric(12,2); v_qty numeric(12,3); v_min numeric(12,3);
 v_track boolean; v_active boolean; v_diff numeric(12,3);
 v_fardo boolean; v_factor integer; v_fardo_price numeric(12,2);
 v_fardo_barcode text; v_closed integer; v_loose numeric(12,3);
begin
 if not private.is_admin() then raise exception 'Somente administrador pode modificar produtos' using errcode='42501'; end if;
 if jsonb_typeof(p_data)<>'object' then raise exception 'Dados inválidos'; end if;
 v_name:=trim(coalesce(p_data->>'name',''));
 if length(v_name)<2 or length(v_name)>160 then raise exception 'Nome inválido'; end if;
 v_category:=nullif(p_data->>'category_id','')::bigint;
 if v_category is not null and not exists(select 1 from public.categories where id=v_category and active) then raise exception 'Categoria inválida'; end if;
 v_cost:=coalesce((p_data->>'purchase_price')::numeric,0);
 v_price:=coalesce((p_data->>'sale_price')::numeric,0);
 v_qty:=coalesce((p_data->>'stock_qty')::numeric,0);
 v_min:=coalesce((p_data->>'min_stock')::numeric,0);
 if v_cost<0 or v_price<0 or (p_product_id is null and v_qty<0) or v_min<0 or v_cost>999999 or v_price>999999 or v_qty>999999 then raise exception 'Valores fora do limite'; end if;
 v_track:=coalesce((p_data->>'track_stock')::boolean,false);
 v_active:=coalesce((p_data->>'active')::boolean,true);
 v_fardo:=coalesce((p_data->>'fardo_enabled')::boolean,false);
 v_factor:=coalesce((p_data->>'units_per_fardo')::integer,12);
 v_fardo_price:=coalesce((p_data->>'fardo_sale_price')::numeric,0);
 v_fardo_barcode:=nullif(trim(coalesce(p_data->>'fardo_barcode','')),'');
 if v_factor not between 2 and 120 then raise exception 'Unidades por fardo devem ser de 2 a 120';end if;
 if v_fardo_price<0 or v_fardo_price>999999.99 then raise exception 'Preço do fardo inválido';end if;
 if v_fardo and v_fardo_price<=0 then raise exception 'Informe preço de venda por fardo';end if;
 if v_fardo and not v_track then raise exception 'Ative controle de estoque para vender em fardos';end if;
 if v_fardo and v_fardo_barcode is not null
   and v_fardo_barcode=nullif(trim(coalesce(p_data->>'barcode','')),'') then
   raise exception 'Use códigos diferentes para unidade e fardo';
 end if;
 if v_fardo_barcode is not null and exists(
   select 1 from public.products where barcode=v_fardo_barcode and id is distinct from p_product_id
 ) then raise exception 'Código de fardo já cadastrado como unidade';end if;
 if nullif(trim(coalesce(p_data->>'barcode','')),'') is not null and exists(
   select 1 from public.products where fardo_barcode=nullif(trim(coalesce(p_data->>'barcode','')),'')
      and id is distinct from p_product_id
 ) then raise exception 'Código de unidade já cadastrado como fardo';end if;
 if p_product_id is not null then
   select * into v from public.products where id=p_product_id for update;
   if not found then raise exception 'Produto não encontrado'; end if;
   v_id:=p_product_id;
   v_qty:=v.stock_qty; v_diff:=0;
   IF v.track_stock THEN v_cost:=v.purchase_price; END IF;
   if v.fardo_enabled and (
      v_fardo is distinct from v.fardo_enabled or
      v.units_per_fardo<>v_factor
   ) and (
      v.stock_qty<>0 or exists(
       select 1 from public.order_items i join public.orders o on o.id=i.order_id
       where i.product_id=p_product_id and i.sale_format='fardo' and o.status='active'
      )
   ) then raise exception 'Não é possível alterar o tipo/tamanho do fardo com estoque ou vendas de fardo ativas';
   end if;
   if v_fardo and v.fardo_enabled and v.units_per_fardo=v_factor then
     v_closed:=v.closed_fardos;v_loose:=v.loose_units;
   else v_closed:=0;v_loose:=v.stock_qty;end if;
   update public.products set name=v_name,category_id=v_category,
      barcode=nullif(trim(coalesce(p_data->>'barcode','')),''),
      sku=nullif(trim(coalesce(p_data->>'sku','')),''),
      unit=left(coalesce(nullif(trim(p_data->>'unit'),''),'UN'),20),
      purchase_price=v_cost,sale_price=v_price,track_stock=v_track,stock_qty=v_qty,
      min_stock=v_min,active=v_active,updated_at=now(),
      fardo_enabled=v_fardo,units_per_fardo=v_factor,fardo_sale_price=v_fardo_price,
      fardo_barcode=v_fardo_barcode,closed_fardos=v_closed,loose_units=v_loose
      where id=v_id;
 else
   v_qty:=0; v_diff:=0;
   insert into public.products(
      category_id,name,barcode,sku,unit,purchase_price,sale_price,track_stock,stock_qty,min_stock,active,
      fardo_enabled,units_per_fardo,fardo_sale_price,fardo_barcode,closed_fardos,loose_units)
    values(v_category,v_name,nullif(trim(coalesce(p_data->>'barcode','')),''),
      nullif(trim(coalesce(p_data->>'sku','')),''),
      left(coalesce(nullif(trim(p_data->>'unit'),''),'UN'),20),
      v_cost,v_price,v_track,v_qty,v_min,v_active,
      v_fardo,v_factor,v_fardo_price,v_fardo_barcode,0,0) returning id into v_id;
 end if;
 if v_diff<>0 and (v_track or (p_product_id is not null and v.track_stock)) then
    insert into public.stock_movements(product_id,qty_change,reason,actor)
    values(v_id,v_diff,'ajuste',auth.uid());
 end if;
 return v_id;
end$function$
;

-- Atualização record_fardo_entry
CREATE OR REPLACE FUNCTION public.record_fardo_entry(p_product_id uuid, p_fardos integer, p_cost_per_fardo numeric, p_note text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_actor uuid:=auth.uid();
 v public.products%rowtype;
 v_existing public.stock_movements%rowtype;
 v_units numeric(12,3);
 v_after numeric(12,3);
 v_cost numeric(16,4);
 v_total numeric(18,2);
 v_new_closed integer;
 v_new_loose numeric(12,3);
 v_opened integer:=0;
begin
 if v_actor is null or not private.is_admin() then raise exception 'Apenas administrador pode registrar entrada' using errcode='42501';end if;
 if p_product_id is null or p_request_id is null then raise exception 'Identificador inválido';end if;
 if p_fardos is null or p_fardos<1 or p_fardos>100000 then raise exception 'Quantidade de fardos inválida';end if;
 if p_cost_per_fardo is null or p_cost_per_fardo<=0 or p_cost_per_fardo>999999.99 or p_cost_per_fardo<>round(p_cost_per_fardo,2) then
   raise exception 'Custo do fardo deve ser maior que zero com até 2 casas decimais';end if;
 if length(trim(coalesce(p_note,'')))>300 then raise exception 'Observação limitada a 300 caracteres';end if;
 select * into v_existing from public.stock_movements where request_id=p_request_id;
 if found then
   if v_existing.product_id<>p_product_id or v_existing.reason<>'entrada'
     or v_existing.fardo_entry_qty<>p_fardos or v_existing.entry_unit_cost<>p_cost_per_fardo then
      raise exception 'Essa requisição já pertence a outra entrada';end if;
   return jsonb_build_object('stock_qty',v_existing.qty_after,'average_cost',v_existing.avg_cost_after,
      'entry_total',v_existing.entry_total_cost);
 end if;
 select * into v from public.products where id=p_product_id for update;
 if not found or not v.active or not v.track_stock or not v.fardo_enabled then
   raise exception 'Produto inexistente ou sem controle de fardos';end if;
 select * into v_existing from public.stock_movements where request_id=p_request_id;
 if found then
   if v_existing.product_id<>p_product_id or v_existing.reason<>'entrada'
      or v_existing.fardo_entry_qty<>p_fardos or v_existing.entry_unit_cost<>p_cost_per_fardo then
     raise exception 'Essa requisição já pertence a outra entrada';end if;
   return jsonb_build_object('stock_qty',v_existing.qty_after,'average_cost',v_existing.avg_cost_after,
      'entry_total',v_existing.entry_total_cost);
 end if;
 v_units:=p_fardos*v.units_per_fardo;
 v_after:=v.stock_qty+v_units;
 if v_after>999999 then raise exception 'Estoque acima do máximo permitido';end if;
 v_total:=round(p_fardos*p_cost_per_fardo,2);
 -- O recebimento cobre primeiro os déficits; custo médio só pondera
 -- estoque positivo anterior (evita divisão por zero e custo negativo).
 v_cost:=CASE WHEN v.stock_qty<=0 THEN round(p_cost_per_fardo/v.units_per_fardo,4)
    ELSE round((v.stock_qty*v.purchase_price+v_total)/v_after,4) END;
 v_new_closed:=v.closed_fardos+p_fardos;
 v_new_loose:=v.loose_units;
 -- Se havia avulsas vendidas sem estoque, abrir fardos recebidos
 -- para abater a dívida e deixar quantidades fisicamente coerentes.
 if v_new_loose<0 and v_new_closed>0 then
    v_opened:=least(v_new_closed,ceil(-v_new_loose/v.units_per_fardo)::integer);
    v_new_closed:=v_new_closed-v_opened;
    v_new_loose:=v_new_loose+v_opened*v.units_per_fardo;
 end if;
 update public.products
 set stock_qty=v_after,closed_fardos=v_new_closed,loose_units=v_new_loose,
     purchase_price=v_cost,updated_at=now()
 where id=p_product_id;
 insert into public.stock_movements(
  product_id,qty_change,reason,actor,note,qty_before,qty_after,request_id,
  entry_unit_cost,entry_total_cost,avg_cost_before,avg_cost_after,
  fardo_entry_qty,units_per_fardo_snapshot,
  closed_fardos_before,closed_fardos_after,loose_units_before,loose_units_after,fardos_opened
 )values(
  p_product_id,v_units,'entrada',v_actor,nullif(trim(coalesce(p_note,'')),''),v.stock_qty,v_after,p_request_id,
  p_cost_per_fardo,v_total,v.purchase_price,v_cost,
  p_fardos,v.units_per_fardo,
  v.closed_fardos,v_new_closed,v.loose_units,v_new_loose,v_opened
 );
 return jsonb_build_object('stock_qty',v_after,'closed_fardos',v_new_closed,
   'loose_units',v_new_loose,'average_cost',v_cost,'entry_total',v_total);
end$function$
;

-- Atualização record_stock_entry
CREATE OR REPLACE FUNCTION public.record_stock_entry(p_product_id uuid, p_quantity numeric, p_unit_cost numeric, p_note text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_actor uuid:=auth.uid();
 v_product public.products%rowtype;
 v_old_qty numeric(12,3);
 v_new_qty numeric(12,3);
 v_old_cost numeric(16,4);
 v_avg_cost numeric(16,4);
 v_total numeric(18,2);
 v_note text;
 v_existing record;
BEGIN
 IF v_actor IS NULL OR NOT private.is_admin() THEN
   RAISE EXCEPTION 'Somente administradores podem registrar entradas no estoque'
     USING errcode='42501';
 END IF;
 IF p_product_id IS NULL OR p_request_id IS NULL THEN
   RAISE EXCEPTION 'Produto ou identificador de operação inválido';
 END IF;
 IF p_quantity IS NULL OR p_quantity<=0 OR p_quantity>100000
    OR p_quantity<>round(p_quantity,3) THEN
   RAISE EXCEPTION 'Quantidade deve ser maior que zero, até 100.000, com três casas decimais';
 END IF;
 IF p_unit_cost IS NULL OR p_unit_cost<=0 OR p_unit_cost>999999.99
    OR p_unit_cost<>round(p_unit_cost,2) THEN
   RAISE EXCEPTION 'Informe um preço de entrada válido, maior que zero, com até dois centavos';
 END IF;
 IF length(trim(coalesce(p_note,'')))>300 THEN
   RAISE EXCEPTION 'Observação limitada a 300 caracteres';
 END IF;
 v_note:=nullif(left(trim(coalesce(p_note,'')),300),'');
 SELECT product_id,reason,qty_change,entry_unit_cost,entry_total_cost,avg_cost_after,qty_after
 INTO v_existing FROM public.stock_movements WHERE request_id=p_request_id;
 IF FOUND THEN
   IF v_existing.product_id<>p_product_id OR v_existing.reason<>'entrada'
      OR v_existing.qty_change<>p_quantity OR v_existing.entry_unit_cost<>p_unit_cost THEN
      RAISE EXCEPTION 'Requisição de entrada já utilizada com dados diferentes';
   END IF;
   RETURN jsonb_build_object(
     'stock_qty',v_existing.qty_after,
     'average_cost',v_existing.avg_cost_after,
     'entry_total',v_existing.entry_total_cost);
 END IF;
 SELECT * INTO v_product FROM public.products
   WHERE id=p_product_id FOR UPDATE;
 IF NOT FOUND OR NOT v_product.active OR NOT v_product.track_stock THEN
   RAISE EXCEPTION 'Produto inexistente, inativo ou sem controle de estoque';
 END IF;
 IF v_product.fardo_enabled THEN
   RAISE EXCEPTION 'Este produto recebe mercadorias em fardos. Selecione Entrada de Fardos.';
 END IF;
 -- Repeat under product lock to prevent a concurrent duplicate entry.
 SELECT product_id,reason,qty_change,entry_unit_cost,entry_total_cost,avg_cost_after,qty_after
 INTO v_existing FROM public.stock_movements WHERE request_id=p_request_id;
 IF FOUND THEN
   IF v_existing.product_id<>p_product_id OR v_existing.reason<>'entrada'
      OR v_existing.qty_change<>p_quantity OR v_existing.entry_unit_cost<>p_unit_cost THEN
      RAISE EXCEPTION 'Requisição de entrada já utilizada com dados diferentes';
   END IF;
   RETURN jsonb_build_object(
     'stock_qty',v_existing.qty_after,
     'average_cost',v_existing.avg_cost_after,
     'entry_total',v_existing.entry_total_cost);
 END IF;
 v_old_qty:=v_product.stock_qty;
 v_old_cost:=coalesce(v_product.purchase_price,0);
 v_new_qty:=v_old_qty+p_quantity;
 IF v_new_qty>999999 THEN RAISE EXCEPTION 'Estoque excede o limite permitido';END IF;
 -- Estoque <=0 representa débito já consumido. A entrada deve
 -- amortizar o débito sem dividir por zero nem produzir custo negativo.
 v_avg_cost:=CASE WHEN v_old_qty<=0
   THEN p_unit_cost
   ELSE round((v_old_qty*v_old_cost+p_quantity*p_unit_cost)/v_new_qty,4)
 END;
 v_total:=round(p_quantity*p_unit_cost,2);
 UPDATE public.products
 SET stock_qty=v_new_qty,loose_units=v_new_qty,purchase_price=v_avg_cost,updated_at=now()
 WHERE id=p_product_id;
 INSERT INTO public.stock_movements(
   product_id,qty_change,reason,actor,note,qty_before,qty_after,request_id,
   entry_unit_cost,entry_total_cost,avg_cost_before,avg_cost_after
 ) VALUES(
   p_product_id,p_quantity,'entrada',v_actor,v_note,v_old_qty,v_new_qty,p_request_id,
   p_unit_cost,v_total,v_old_cost,v_avg_cost
 );
 RETURN jsonb_build_object(
   'stock_qty',v_new_qty,'average_cost',v_avg_cost,'entry_total',v_total);
END $function$
;
