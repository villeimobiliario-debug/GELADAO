create table public.catalog_settings (
 id integer primary key default 1 check(id=1),
 enabled boolean not null default false,
 title text not null default 'GELADÃO' check(char_length(title) between 1 and 80),
 subtitle text not null default 'Distribuidora de Bebidas' check(char_length(subtitle)<=160),
 whatsapp text not null default '' check(whatsapp='' or whatsapp ~ '^55[1-9][0-9][0-9]{8,9}$'),
 show_prices boolean not null default true,
 check(not enabled or whatsapp<>'')
);
insert into public.catalog_settings(id) values(1);
create table public.catalog_products (
 product_id uuid primary key references public.products(id) on delete cascade,
 visible boolean not null default true,
 photo_path text check(photo_path is null or photo_path ~ ('^'||product_id::text||'/[a-f0-9-]{36}\.jpg$'))
);
alter table public.catalog_settings enable row level security;
alter table public.catalog_products enable row level security;
revoke all on public.catalog_settings,public.catalog_products from public,anon,authenticated;
grant select,update on public.catalog_settings to authenticated;
grant select,insert,update,delete on public.catalog_products to authenticated;
create policy catalog_settings_admin on public.catalog_settings for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy catalog_products_admin on public.catalog_products for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('geladao-catalog','geladao-catalog',true,524288,array['image/jpeg']);
create policy catalog_photo_admin_read on storage.objects for select to authenticated using(bucket_id='geladao-catalog' and (select private.is_admin()));
create policy catalog_photo_admin_upload on storage.objects for insert to authenticated with check(bucket_id='geladao-catalog' and (select private.is_admin()) and name ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}\.jpg$');
create policy catalog_photo_admin_delete on storage.objects for delete to authenticated using(bucket_id='geladao-catalog' and (select private.is_admin()));
-- Public read-only projection; never exposes costs, stock, private phone, customers or orders.
create function private.catalog_public_payload() returns jsonb
language sql stable security definer set search_path='' as $$
 select case when not s.enabled then jsonb_build_object('enabled',false)
 else jsonb_build_object('enabled',true,'title',s.title,'subtitle',s.subtitle,'whatsapp',s.whatsapp,'show_prices',s.show_prices,
 'products',coalesce((select jsonb_agg(jsonb_build_object(
 'id',p.id,'name',p.name,'category',coalesce(c.name,'Outros'),'category_id',c.id,'icon',coalesce(c.icon,'📦'),
 'photo_path',cp.photo_path,'sale_price',case when s.show_prices then p.sale_price end,
 'fardo_enabled',p.fardo_enabled,'units_per_fardo',p.units_per_fardo,
 'fardo_sale_price',case when s.show_prices and p.fardo_enabled then p.fardo_sale_price end
 ) order by coalesce(c.name,'Outros'),p.name,p.id)
 from public.products p left join public.categories c on c.id=p.category_id left join public.catalog_products cp on cp.product_id=p.id
 where p.active and coalesce(cp.visible,true) and coalesce(c.active,true)), '[]'::jsonb)) end
 from public.catalog_settings s where s.id=1
$$;
revoke all on function private.catalog_public_payload() from public,anon,authenticated;
grant execute on function private.catalog_public_payload() to anon,authenticated;
create function public.get_public_catalog() returns jsonb language sql stable security invoker set search_path='' as $$
 select private.catalog_public_payload()
$$;
revoke all on function public.get_public_catalog() from public,anon,authenticated;
grant execute on function public.get_public_catalog() to anon,authenticated;

alter function public.get_public_catalog() security definer;
revoke all on function private.catalog_public_payload() from public,anon,authenticated;
