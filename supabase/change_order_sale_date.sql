create or replace function public.change_order_sale_date(p_order_id uuid,p_expected_version integer,p_sale_date date)
returns uuid
language plpgsql security definer set search_path=''
as $$
declare
 v_actor uuid:=auth.uid();
 v_order public.orders%rowtype;
 v_sold_at timestamptz;
begin
 if v_actor is null or not private.is_staff() then raise exception 'Acesso não autorizado' using errcode='42501'; end if;
 if p_sale_date is null or not isfinite(p_sale_date) or p_sale_date>(now() at time zone 'America/Fortaleza')::date then
  raise exception 'Informe uma data válida, não posterior a hoje';
 end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found or v_order.status<>'active' then raise exception 'Venda ativa não encontrada'; end if;
 if p_expected_version is null or p_expected_version<>v_order.version then raise exception 'Venda alterada em outra sessão. Atualize o histórico'; end if;
 if v_order.payment_method='conta' or exists(select 1 from public.credit_sales where order_id=p_order_id) then
  raise exception 'Venda fiada protegida. Consulte a aba Fiados.';
 end if;
 v_sold_at:=(p_sale_date+(v_order.sold_at at time zone 'America/Fortaleza')::time) at time zone 'America/Fortaleza';
 if v_sold_at=v_order.sold_at then return p_order_id; end if;
 update public.orders set sold_at=v_sold_at,updated_at=now(),updated_by=v_actor,version=version+1 where id=p_order_id;
 insert into public.order_events(order_id,event_type,before_data,after_data,actor)
 values(p_order_id,'editada',to_jsonb(v_order),(select to_jsonb(o) from public.orders o where o.id=p_order_id),v_actor);
 return p_order_id;
end;
$$;
revoke all on function public.change_order_sale_date(uuid,integer,date) from public,anon,authenticated;
grant execute on function public.change_order_sale_date(uuid,integer,date) to authenticated;
