create table if not exists private.delivery_print_queue(
 order_id uuid primary key references public.orders(id) on delete cascade,
 state text not null default 'pending' check(state in ('pending','printing','submitted','review')),
 created_at timestamptz not null default now(),
 claimed_at timestamptz, claim_token uuid, claimed_by uuid,
 finished_at timestamptz
);
alter table private.delivery_print_queue enable row level security;
revoke all on private.delivery_print_queue from public,anon,authenticated;
create index if not exists delivery_print_pending_idx on private.delivery_print_queue(created_at) where state='pending';
create or replace function private.enqueue_delivery_print()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.channel='delivery' and new.status='active' then
  insert into private.delivery_print_queue(order_id) values(new.id) on conflict(order_id) do nothing;
 end if;
 return new;
end $$;
revoke all on function private.enqueue_delivery_print() from public,anon,authenticated;
drop trigger if exists enqueue_delivery_print on public.orders;
create trigger enqueue_delivery_print after insert on public.orders for each row execute function private.enqueue_delivery_print();

create or replace function public.claim_delivery_print(p_order_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_order uuid; v_token uuid; v_state text;
begin
 if auth.uid() is null or not private.is_staff() then raise exception 'Acesso negado' using errcode='42501';end if;
 -- A lost browser after dispatch is uncertain, never retry automatically.
 update private.delivery_print_queue set state='review' where state='printing' and claimed_at<now()-interval '5 minutes';
 if p_order_id is not null then
  if not exists(select 1 from public.orders where id=p_order_id and channel='delivery' and status='active') then raise exception 'Pedido indisponível';end if;
  select state into v_state from private.delivery_print_queue where order_id=p_order_id for update;
  if not found or v_state='submitted' then return jsonb_build_object('status','manual');end if;
  if v_state='printing' then return jsonb_build_object('status','busy');end if;
  v_order:=p_order_id;
 else
  select q.order_id into v_order from private.delivery_print_queue q join public.orders o on o.id=q.order_id
  where q.state='pending' and o.status='active' and o.channel='delivery' order by q.created_at,q.order_id limit 1 for update of q skip locked;
  if not found then return null;end if;
 end if;
 v_token:=gen_random_uuid();
 update private.delivery_print_queue set state='printing',claimed_at=now(),claimed_by=auth.uid(),claim_token=v_token,finished_at=null where order_id=v_order;
 return jsonb_build_object('status','claimed','orderId',v_order,'token',v_token);
end $$;
revoke all on function public.claim_delivery_print(uuid) from public,anon;
grant execute on function public.claim_delivery_print(uuid) to authenticated;
create or replace function public.finish_delivery_print(p_order_id uuid,p_token uuid,p_submitted boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.is_staff() then raise exception 'Acesso negado' using errcode='42501';end if;
 update private.delivery_print_queue set state=case when p_submitted is true then 'submitted' else 'review' end,finished_at=now()
 where order_id=p_order_id and claim_token=p_token and claimed_by=auth.uid() and state in ('printing','review');
 return found;
end $$;
revoke all on function public.finish_delivery_print(uuid,uuid,boolean) from public,anon;
grant execute on function public.finish_delivery_print(uuid,uuid,boolean) to authenticated;
create or replace function public.delivery_print_status()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.is_staff() then raise exception 'Acesso negado' using errcode='42501';end if;
 return (select jsonb_build_object('pending',count(*) filter(where q.state='pending'),'review',count(*) filter(where q.state='review' or (q.state='printing' and q.claimed_at<now()-interval '5 minutes')),'printing',count(*) filter(where q.state='printing' and q.claimed_at>=now()-interval '5 minutes')) from private.delivery_print_queue q join public.orders o on o.id=q.order_id where o.status='active');
end $$;
revoke all on function public.delivery_print_status() from public,anon;
grant execute on function public.delivery_print_status() to authenticated;
