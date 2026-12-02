-- Delivery: use the same credit ledger as the counter.
create or replace function private.register_delivery_credit()
returns trigger language plpgsql set search_path to '' as $$
begin
 if new.channel <> 'delivery' or new.status <> 'active' or new.payment_method <> 'conta' then
  return new;
 end if;
 if exists(select 1 from public.credit_sales where order_id=new.id) then return new; end if;
 if new.payment_status <> 'pending' or new.collect_on_delivery or new.delivery_collection_amount is not null then
  raise exception 'Venda fiada não pode ser marcada como recebida ou cobrada na entrega';
 end if;
 if new.customer_id is null or not exists(select 1 from public.customers where id=new.customer_id and active) then
  raise exception 'Selecione ou cadastre um cliente ativo para o fiado';
 end if;
 if new.total <= 0 or new.total > 999999.99 then raise exception 'Valor fiado inválido'; end if;
 -- Serialize credit creation and receipts for this customer.
 perform 1 from public.customers where id=new.customer_id for update;
 insert into public.credit_sales(order_id,customer_id,credit_amount,created_by)
 values(new.id,new.customer_id,new.total,new.updated_by);
 insert into public.order_events(order_id,event_type,before_data,after_data,actor)
 values(new.id,'fiado_aberto',null,jsonb_build_object('customer_id',new.customer_id,'credit_amount',new.total,'received_at_sale',0),new.updated_by);
 return new;
end $$;
revoke all on function private.register_delivery_credit() from public, anon, authenticated;
drop trigger if exists register_delivery_credit on public.orders;
create trigger register_delivery_credit after update of total,payment_method,customer_id,payment_status,collect_on_delivery,delivery_collection_amount on public.orders
for each row execute function private.register_delivery_credit();

-- Preserve financial protection. Allow only delivery logistics to change.
create or replace function private.protect_credit_order()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
 if exists(select 1 from public.credit_sales where order_id=old.id) then
  if tg_op='UPDATE' and old.channel='delivery' and old.status='active' then
   if (to_jsonb(new)-array['stage','delivered_at','version','updated_at','updated_by']) =
      (to_jsonb(old)-array['stage','delivered_at','version','updated_at','updated_by'])
      and ((old.stage in ('pedidos','aguardando_pagamento') and new.stage='entregues' and new.delivered_at is not null)
        or (old.stage in ('entregues','aguardando_pagamento') and new.stage='pedidos' and new.delivered_at is null)) then
    return new;
   end if;
  end if;
  raise exception 'Venda fiada registrada. Consulte a aba Fiados; não é possível alterar ou cancelar pelo histórico comum.';
 end if;
 return coalesce(new,old);
end $$;

create or replace function public.advance_delivery(p_order_id uuid,p_expected_version integer)
returns void language plpgsql security definer set search_path to '' as $$
declare v public.orders%rowtype; v_actor uuid:=auth.uid(); v_credit boolean;
begin
 if v_actor is null or not private.is_staff() then raise exception 'Acesso negado' using errcode='42501'; end if;
 select * into v from public.orders where id=p_order_id for update;
 if not found or v.channel<>'delivery' or v.status<>'active' then raise exception 'Pedido delivery inválido'; end if;
 if p_expected_version is null or p_expected_version<>v.version then raise exception 'Pedido foi alterado. Atualize a página'; end if;
 select exists(select 1 from public.credit_sales where order_id=v.id) into v_credit;
 if v_credit then
  if v.stage not in ('pedidos','aguardando_pagamento') then raise exception 'Pedido já está concluído'; end if;
  update public.orders set delivered_at=coalesce(delivered_at,now()),stage='entregues',
   version=version+1,updated_by=v_actor,updated_at=now() where id=p_order_id;
 elsif v.stage='pedidos' then
  update public.orders set delivered_at=now(),stage=case when payment_status='paid' then 'entregues' else 'aguardando_pagamento' end,
   version=version+1,updated_by=v_actor,updated_at=now() where id=p_order_id;
 elsif v.stage='aguardando_pagamento' then
  if v.payment_method='nao_informado' then raise exception 'Edite o pedido e informe a forma de pagamento antes de confirmar'; end if;
  update public.orders set payment_status='paid',paid_at=now(),stage='entregues',collect_on_delivery=false,
   version=version+1,updated_by=v_actor,updated_at=now() where id=p_order_id;
 else raise exception 'Pedido já está concluído'; end if;
 insert into public.order_events(order_id,event_type,before_data,after_data,actor)
 values(p_order_id,'avanco',to_jsonb(v),(select to_jsonb(o) from public.orders o where o.id=p_order_id),v_actor);
end $$;

-- Backfill only active, unpaid, explicitly fiado orders with an active customer.
with inserted as (
 insert into public.credit_sales(order_id,customer_id,credit_amount,created_by,created_at)
 select o.id,o.customer_id,o.total,o.created_by,o.created_at
 from public.orders o join public.customers c on c.id=o.customer_id and c.active
 where o.channel='delivery' and o.status='active' and o.payment_method='conta' and o.payment_status='pending'
 and not o.collect_on_delivery and o.delivery_collection_amount is null and o.total between 0.01 and 999999.99
 on conflict(order_id) do nothing
 returning order_id,customer_id,credit_amount,created_by
)
insert into public.order_events(order_id,event_type,before_data,after_data,actor)
select order_id,'fiado_aberto',null,jsonb_build_object('customer_id',customer_id,'credit_amount',credit_amount,'received_at_sale',0,'recovered',true),created_by from inserted;
