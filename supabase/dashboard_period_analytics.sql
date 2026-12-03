create or replace function public.geladao_dashboard(p_period text,p_start date default null,p_end date default null)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
 tz constant text:='America/Fortaleza'; now_local timestamp:=now() at time zone 'America/Fortaleza';
 today date:=now_local::date; first_day date; last_day date; from_local timestamp; to_local timestamp;
 prev_from timestamp; prev_to timestamp; days_count integer; step interval; hourly boolean; result jsonb;
begin
 if p_period='hoje' then first_day:=today; last_day:=today;
 elsif p_period='ontem' then first_day:=today-1;last_day:=today-1;
 elsif p_period='7dias' then first_day:=today-6;last_day:=today;
 elsif p_period='mes' then first_day:=date_trunc('month',now_local)::date;last_day:=today;
 elsif p_period='custom' then first_day:=p_start;last_day:=p_end;
 else raise exception 'Período inválido';end if;
 if first_day is null or last_day is null or first_day>last_day or last_day>today or last_day-first_day>3660 then raise exception 'Informe um intervalo válido de até dez anos, sem datas futuras';end if;
 days_count:=last_day-first_day+1;
 from_local:=first_day::timestamp;to_local:=least((last_day+1)::timestamp,now_local);
 prev_from:=from_local-days_count*interval '1 day';prev_to:=prev_from+(to_local-from_local);
 hourly:=days_count=1;step:=case when hourly then interval '1 hour' else interval '1 day' end;
 with current_orders as materialized (
  select id,channel,sold_at,subtotal,discount,total,cost_total from public.orders
  where status='active' and sold_at>=from_local at time zone tz and sold_at<to_local at time zone tz
 ), previous_orders as (
  select subtotal,discount,total,cost_total from public.orders
  where status='active' and sold_at>=prev_from at time zone tz and sold_at<prev_to at time zone tz
 ), aggregates as (
  select coalesce(sum(total),0) revenue,coalesce(sum(subtotal-discount-cost_total),0) profit,
   coalesce(sum(subtotal-discount),0) net_products,count(*) orders,
   coalesce(sum(total) filter(where channel='balcao'),0) counter,
   coalesce(sum(total) filter(where channel='delivery'),0) delivery
  from current_orders
 ), previous as (
  select coalesce(sum(total),0) revenue,coalesce(sum(subtotal-discount-cost_total),0) profit,
   coalesce(sum(subtotal-discount),0) net_products,count(*) orders from previous_orders
 ), buckets as (
  select date_trunc(case when hourly then 'hour' else 'day' end,sold_at at time zone tz) bucket,sum(total) revenue
  from current_orders group by 1
 ), series as (
  select g.bucket,coalesce(b.revenue,0) revenue from generate_series(from_local,date_trunc(case when hourly then 'hour' else 'day' end,to_local-interval '1 microsecond'),step) g(bucket)
  left join buckets b on b.bucket=g.bucket
 ), ranked as (
  select coalesce(i.product_id::text,'name:'||i.product_name) id,
   (array_agg(i.product_name order by o.sold_at desc,i.id desc))[1] name,
   sum(i.quantity*case when i.sale_format='fardo' then greatest(coalesce(i.units_per_fardo,1),1) else 1 end) quantity,
   sum(i.line_total-case when o.subtotal>0 then o.discount*i.line_total/o.subtotal else 0 end) revenue,
   sum(i.line_total-i.line_cost-case when o.subtotal>0 then o.discount*i.line_total/o.subtotal else 0 end) profit
  from current_orders o join public.order_items i on i.order_id=o.id group by 1
 )
 select jsonb_build_object(
 'start',first_day,'end',last_day,'previousStart',prev_from::date,'previousEnd', (prev_to-interval '1 microsecond')::date,'hourly',hourly,
 'current',to_jsonb(a),'previous',to_jsonb(p),
 'series',coalesce((select jsonb_agg(jsonb_build_object('label',to_char(bucket,case when hourly then 'HH24"h"' else 'DD/MM' end),'date',to_char(bucket,'YYYY-MM-DD HH24:MI'),'value',revenue) order by bucket) from series),'[]'::jsonb),
 'rankings',jsonb_build_object(
 'quantity',coalesce((select jsonb_agg(to_jsonb(r)) from (select * from ranked order by quantity desc,name,id limit 5) r),'[]'::jsonb),
 'revenue',coalesce((select jsonb_agg(to_jsonb(r)) from (select * from ranked order by revenue desc,name,id limit 5) r),'[]'::jsonb),
 'profit',coalesce((select jsonb_agg(to_jsonb(r)) from (select * from ranked order by profit desc,name,id limit 5) r),'[]'::jsonb))
 ) into result from aggregates a cross join previous p;
 return result;
end $$;
revoke all on function public.geladao_dashboard(text,date,date) from public,anon;
grant execute on function public.geladao_dashboard(text,date,date) to authenticated;
