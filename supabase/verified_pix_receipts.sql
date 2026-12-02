-- Banco: um Pix bancário só pode ser associado a uma venda.
create table if not exists private.pix_receipt_links (
 payment_id text primary key check (payment_id ~ '^[0-9]{1,30}$'),
 order_id uuid not null unique references public.orders(id),
 request_id uuid not null unique,
 amount_cents bigint not null check (amount_cents between 1 and 99999999),
 approved_epoch bigint not null,
 confirmed_by uuid not null references auth.users(id),
 confirmed_at timestamptz not null default now()
);
alter table private.pix_receipt_links enable row level security;
revoke all on private.pix_receipt_links from public,anon,authenticated;
-- Preserve the generated key across deployments. Never return its value.
do $$ begin
 if not exists(select 1 from vault.secrets where name='geladao_pix_signing_v1') then
  perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'geladao_pix_signing_v1','Assinatura exclusiva Cloudflare / confirmação Pix');
 end if;
end $$;

create or replace function public.pix_used_ids(p_ids text[])
returns text[] language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.is_staff() then raise exception 'Acesso negado' using errcode='42501'; end if;
 if p_ids is null or cardinality(p_ids)>100 then raise exception 'Consulta inválida'; end if;
 return coalesce((select array_agg(payment_id) from private.pix_receipt_links where payment_id=any(p_ids)),array[]::text[]);
end $$;
revoke all on function public.pix_used_ids(text[]) from public,anon;
grant execute on function public.pix_used_ids(text[]) to authenticated;

create or replace function public.save_balcao_verified_pix(p_data jsonb,p_payment_id text,p_amount_cents bigint,p_approved_epoch bigint,p_issued_epoch bigint,p_signature text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 v_actor uuid:=auth.uid();v_req uuid;v_secret text;v_msg text;v_expected text;
 v_order_id uuid;v_link private.pix_receipt_links%rowtype;v_order public.orders%rowtype;
 v_now bigint:=floor(extract(epoch from clock_timestamp()));
begin
 if v_actor is null or not private.is_staff() then raise exception 'Acesso negado' using errcode='42501'; end if;
 if p_data->>'channel' is distinct from 'balcao' or p_data->>'payment_method' is distinct from 'pix' or coalesce((p_data->>'paid')::boolean,false)<>true then
  raise exception 'Venda Pix inválida';
 end if;
 v_req:=nullif(p_data->>'request_id','')::uuid;
 if v_req is null or p_payment_id is null or p_payment_id !~ '^[0-9]{1,30}$' or p_amount_cents is null or p_amount_cents not between 1 and 99999999 or p_approved_epoch is null or p_issued_epoch is null or p_issued_epoch not between v_now-90 and v_now+10 or p_approved_epoch not between v_now-1800 and v_now+10 or p_signature is null or p_signature !~ '^[0-9a-f]{64}$' then
  raise exception 'Confirmação bancária inválida ou expirada';
 end if;
 select decrypted_secret into v_secret from vault.decrypted_secrets where name='geladao_pix_signing_v1';
 if v_secret is null then raise exception 'Integração Pix não configurada'; end if;
 v_msg:=concat_ws('|',v_actor::text,v_req::text,p_payment_id,p_amount_cents::text,p_approved_epoch::text,p_issued_epoch::text);
 v_expected:=encode(extensions.hmac(convert_to(v_msg,'UTF8'),decode(v_secret,'hex'),'sha256'),'hex');
 if v_expected<>p_signature then raise exception 'Assinatura bancária inválida' using errcode='42501'; end if;
 -- Serialize the payment and request, including retries.
 perform pg_advisory_xact_lock(hashtextextended('geladao-pix:'||p_payment_id,0));
 perform pg_advisory_xact_lock(hashtextextended('geladao-pix-order:'||v_req::text,0));
 select * into v_link from private.pix_receipt_links where payment_id=p_payment_id or request_id=v_req limit 1;
 if found then
  if v_link.payment_id=p_payment_id and v_link.request_id=v_req and v_link.amount_cents=p_amount_cents then return v_link.order_id; end if;
  raise exception 'Pix já associado a outra venda';
 end if;
 if exists(select 1 from public.orders where request_id=v_req) then raise exception 'Venda já registrada por outro fluxo. Confira o histórico.';end if;
 v_order_id:=public.save_balcao_checkout(p_data,jsonb_build_array(jsonb_build_object('method','pix','amount',(p_amount_cents::numeric/100)::numeric(12,2),'tendered_amount',null)),null,null);
 select * into v_order from public.orders where id=v_order_id;
 if not found or v_order.request_id is distinct from v_req or v_order.channel<>'balcao' or v_order.payment_method<>'pix' or v_order.payment_status<>'paid' or v_order.status<>'active' or round(v_order.total*100)<>p_amount_cents then
  raise exception 'Valor confirmado não corresponde ao total da venda';
 end if;
 insert into private.pix_receipt_links(payment_id,order_id,request_id,amount_cents,approved_epoch,confirmed_by)
 values(p_payment_id,v_order_id,v_req,p_amount_cents,p_approved_epoch,v_actor);
 return v_order_id;
end $$;
revoke all on function public.save_balcao_verified_pix(jsonb,text,bigint,bigint,bigint,text) from public,anon;
grant execute on function public.save_balcao_verified_pix(jsonb,text,bigint,bigint,bigint,text) to authenticated;
