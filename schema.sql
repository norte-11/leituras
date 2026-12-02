-- =====================================================================
--  Banco do app de Leitura de Medidores (Supabase / Postgres)
--  Como usar: Supabase → SQL Editor → New query → cole tudo → Run.
--  Pode rodar de novo sem problema (cria só o que falta).
-- =====================================================================

-- ---------- perfis: quem é técnico e quem é administração ----------
create table if not exists public.perfis (
  id        uuid primary key references auth.users on delete cascade,
  nome      text not null default '',
  papel     text not null default 'tecnico' check (papel in ('tecnico', 'admin')),
  criado_em timestamptz not null default now()
);

-- cria o perfil automaticamente quando um usuário é cadastrado
create or replace function public.novo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfis (id, nome)
  values (new.id, coalesce(new.raw_user_meta_data->>'nome', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists ao_criar_usuario on auth.users;
create trigger ao_criar_usuario after insert on auth.users
  for each row execute function public.novo_usuario();

-- perfis de usuários que já existiam antes deste script
insert into public.perfis (id, nome)
select id, split_part(email, '@', 1) from auth.users
on conflict (id) do nothing;

create or replace function public.eh_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis where id = auth.uid() and papel = 'admin');
$$;

-- ---------- medidores ----------
create table if not exists public.medidores (
  codigo          text primary key,                 -- o código da etiqueta, ex.: SNS0TL10
  loja            text not null,
  local           text not null default '',
  tipo            text not null default 'agua' check (tipo in ('agua', 'energia')),
  digitos         int  not null default 6,           -- dígitos inteiros do visor (para a virada)
  leitura_inicial numeric not null default 0,
  ativo           boolean not null default true,
  criado_em       timestamptz not null default now()
);

-- ---------- leituras ----------
create table if not exists public.leituras (
  id         uuid primary key default gen_random_uuid(),
  client_id  text not null unique,                   -- gerado no celular; evita duplicar em reenvio
  medidor    text not null references public.medidores (codigo) on update cascade,
  valor      numeric not null check (valor >= 0),
  lido_em    timestamptz not null default now(),
  ocorrencia text not null default 'normal' check (ocorrencia in ('normal', 'virada', 'troca')),
  alerta     text not null default '',
  obs        text not null default '',
  foto       text,                                   -- caminho no Storage (bucket "fotos")
  autor      uuid references auth.users default auth.uid(),
  criado_em  timestamptz not null default now()
);
create index if not exists leituras_medidor_data on public.leituras (medidor, lido_em);

-- ---------- regras de acesso (RLS) ----------
alter table public.perfis    enable row level security;
alter table public.medidores enable row level security;
alter table public.leituras  enable row level security;

drop policy if exists "perfil: ver o próprio ou admin" on public.perfis;
create policy "perfil: ver o próprio ou admin" on public.perfis
  for select to authenticated using (id = auth.uid() or public.eh_admin());
drop policy if exists "perfil: admin altera" on public.perfis;
create policy "perfil: admin altera" on public.perfis
  for update to authenticated using (public.eh_admin()) with check (public.eh_admin());

drop policy if exists "medidores: logados leem" on public.medidores;
create policy "medidores: logados leem" on public.medidores
  for select to authenticated using (true);
drop policy if exists "medidores: admin grava" on public.medidores;
create policy "medidores: admin grava" on public.medidores
  for all to authenticated using (public.eh_admin()) with check (public.eh_admin());

drop policy if exists "leituras: logados leem" on public.leituras;
create policy "leituras: logados leem" on public.leituras
  for select to authenticated using (true);
drop policy if exists "leituras: logados registram em seu nome" on public.leituras;
create policy "leituras: logados registram em seu nome" on public.leituras
  for insert to authenticated with check (autor = auth.uid());
drop policy if exists "leituras: admin corrige" on public.leituras;
create policy "leituras: admin corrige" on public.leituras
  for update to authenticated using (public.eh_admin()) with check (public.eh_admin());
drop policy if exists "leituras: admin exclui" on public.leituras;
create policy "leituras: admin exclui" on public.leituras
  for delete to authenticated using (public.eh_admin());

-- ---------- fotos (Storage, bucket privado) ----------
insert into storage.buckets (id, name, public)
values ('fotos', 'fotos', false)
on conflict (id) do nothing;

drop policy if exists "fotos: logados enviam" on storage.objects;
create policy "fotos: logados enviam" on storage.objects
  for insert to authenticated with check (bucket_id = 'fotos');
drop policy if exists "fotos: logados veem" on storage.objects;
create policy "fotos: logados veem" on storage.objects
  for select to authenticated using (bucket_id = 'fotos');
drop policy if exists "fotos: admin apaga" on storage.objects;
create policy "fotos: admin apaga" on storage.objects
  for delete to authenticated using (bucket_id = 'fotos' and public.eh_admin());

-- =====================================================================
--  Depois de criar SEU usuário em Authentication → Users, torne-se admin
--  trocando o e-mail abaixo e rodando só esta linha:
--
--  update public.perfis set papel = 'admin', nome = 'Elias'
--  where id = (select id from auth.users where email = 'seu.email@empresa.com.br');
-- =====================================================================
