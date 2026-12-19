-- Historical product sales for the PDV. Uses staff RLS, no elevated access.
create or replace function public.geladao_product_sales_report(p_period text,p_start date default null,p_end date default null)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
 tz constant text:='America/Fortaleza';
 now_local timestamp:=now() at time zone 'America/Fortaleza';
 today date:=now_local::date;
 first_day date; last_day date; from_local timestamp; to_local timestamp; result jsonb;
begin
 if not private.is_staff() then raise exception 'Acesso não autorizado' using errcode='42501'; end if;
 if p_period='hoje' then first_day:=today;last_day:=today;
 elsif p_period='ontem' then first_day:=today-1;last_day:=today-1;
 elsif p_period='7dias' then first_day:=today-6;last_day:=today;
 elsif p_period='mes' then first_day:=date_trunc('month',now_local)::date;last_day:=today;
 elsif p_period='custom' then first_day:=p_start;last_day:=p_end;
 else raise exception 'Período inválido';end if;
 if first_day is null or last_day is null or first_day>last_day or last_day>today then
  raise exception 'Informe um intervalo válido, sem datas futuras';
 end if;
 from_local:=first_day::timestamp;
 to_local:=least((last_day+1)::timestamp,now_local);
 with lines as (
  select i.id,i.product_id,i.product_name,o.sold_at,i.line_total,i.line_cost,o.discount,o.subtotal,
   i.quantity*case when i.sale_format='fardo' then greatest(coalesce(i.units_per_fardo,1),1) else 1 end quantity,
   sum(i.line_total) over w cumulative,
   row_number() over w line_number,
   count(*) over (partition by o.id) line_count
  from public.orders o join public.order_items i on i.order_id=o.id
  where o.status='active' and o.channel in ('balcao','delivery')
    and o.sold_at>=from_local at time zone tz and o.sold_at<to_local at time zone tz
  window w as (partition by o.id order by i.id rows between unbounded preceding and current row)
 ), allocated as (
  -- Difference of rounded cumulative shares allocates the exact order discount,
  -- avoiding accumulating rounding errors in the report's totals.
  select *,case when subtotal>0 then
   round(discount*cumulative/subtotal,2)-round(discount*(cumulative-line_total)/subtotal,2)
  else round(discount*line_number/line_count,2)-round(discount*(line_number-1)/line_count,2)
  end line_discount from lines
 ), grouped as (
  select product_id id,(array_agg(product_name order by sold_at desc,id desc))[1] name,
   sum(quantity) quantity,sum(line_total-line_discount) revenue,
   sum(line_total-line_discount-line_cost) profit
  from allocated group by product_id
 ), rows as (
  select g.*,c.photo_path from grouped g left join public.catalog_products c on c.product_id=g.id
 ), totals as (
  select count(*) products,coalesce(sum(quantity),0) quantity,coalesce(sum(revenue),0) revenue,coalesce(sum(profit),0) profit from grouped
 )
 select jsonb_build_object('start',first_day,'end',last_day,'totals',to_jsonb(t),
   'products',coalesce((select jsonb_agg(to_jsonb(r) order by r.quantity desc,r.name,r.id) from rows r),'[]'::jsonb))
 into result from totals t;
 return result;
end $$;
revoke all on function public.geladao_product_sales_report(text,date,date) from public,anon;
grant execute on function public.geladao_product_sales_report(text,date,date) to authenticated;
