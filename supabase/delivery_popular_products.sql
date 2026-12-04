create or replace function public.delivery_popular_products()
returns table(product_id uuid,quantity numeric)
language sql stable security invoker set search_path='' as $$
 select i.product_id,sum(i.quantity*case when i.sale_format='fardo' then greatest(coalesce(i.units_per_fardo,1),1) else 1 end) as quantity
 from public.orders o join public.order_items i on i.order_id=o.id
 where o.status='active' and o.channel='delivery' and o.sold_at>=now()-interval '30 days' and o.sold_at<=now() and i.product_id is not null
 group by i.product_id order by quantity desc,i.product_id
$$;
revoke all on function public.delivery_popular_products() from public,anon;
grant execute on function public.delivery_popular_products() to authenticated;