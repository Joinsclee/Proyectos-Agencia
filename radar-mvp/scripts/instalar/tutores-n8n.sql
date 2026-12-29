-- Opcional: las tablas de los tutores de n8n (memoria y documentos). La web del Radar no las usa.
-- Solo hace falta si también se montan esos tutores sobre este mismo proyecto.
--   psql "$RADAR_DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/instalar/tutores-n8n.sql
-- Se puede aplicar dos veces.

create extension if not exists vector with schema public;

create table if not exists public.documents (
  id bigserial primary key,
  content text,
  metadata jsonb,
  embedding public.vector(1536)
);
create table if not exists public.memories (
  id bigserial primary key,
  content text,
  metadata jsonb,
  embedding public.vector(1536)
);
create table if not exists public.document_metadata (
  id text primary key,
  title text,
  url text,
  created_at timestamp default now(),
  schema text
);
create table if not exists public.document_rows (
  id serial primary key,
  dataset_id text references public.document_metadata (id),
  row_data jsonb
);
create table if not exists public.n8n_chat_histories (
  id serial primary key,
  session_id varchar(255) not null,
  message jsonb not null
);

create or replace function public.match_documents(query_embedding public.vector, match_count integer default null, filter jsonb default '{}')
returns table (id bigint, content text, metadata jsonb, similarity double precision)
language plpgsql as $$
#variable_conflict use_column
begin
  return query
  select id, content, metadata, 1 - (documents.embedding <=> query_embedding) as similarity
    from documents
   where metadata @> filter
   order by documents.embedding <=> query_embedding
   limit match_count;
end;
$$;

create or replace function public.match_memories(query_embedding public.vector, match_count integer default null, filter jsonb default '{}')
returns table (id bigint, content text, metadata jsonb, similarity double precision)
language plpgsql as $$
#variable_conflict use_column
begin
  return query
  select id, content, metadata, 1 - (memories.embedding <=> query_embedding) as similarity
    from memories
   where metadata @> filter
   order by memories.embedding <=> query_embedding
   limit match_count;
end;
$$;

alter table public.documents enable row level security;
alter table public.memories enable row level security;
alter table public.document_metadata enable row level security;
alter table public.document_rows enable row level security;
alter table public.n8n_chat_histories enable row level security;

revoke all on table public.documents, public.memories, public.document_metadata, public.document_rows,
  public.n8n_chat_histories from public, anon, authenticated;
revoke all on function public.match_documents(public.vector, integer, jsonb),
  public.match_memories(public.vector, integer, jsonb) from public, anon, authenticated;
grant all on table public.documents, public.memories, public.document_metadata, public.document_rows,
  public.n8n_chat_histories to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on function public.match_documents(public.vector, integer, jsonb),
  public.match_memories(public.vector, integer, jsonb) to service_role;
