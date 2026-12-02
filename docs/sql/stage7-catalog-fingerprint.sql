-- Read-only metadata only: never exports checkpoint bodies, identities or JWTs.
select json_build_object(
 'source_digest',split_part(obj_description((select oid from pg_namespace where nspname='multiplan_recovery'),'pg_namespace'),':',3),
 'functions',(select json_agg(json_build_object(
  'name',p.proname,'arguments',pg_get_function_identity_arguments(p.oid),
  'definition_sha256',encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex'),
  'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,'settings',p.proconfig,'acl',p.proacl::text)
  order by p.proname) from pg_proc p where p.pronamespace=(select oid from pg_namespace where nspname='multiplan_recovery')),
 'policies',(select json_agg(json_build_object('table',c.relname,'name',p.polname,'command',p.polcmd,
  'using',pg_get_expr(p.polqual,p.polrelid),'check',pg_get_expr(p.polwithcheck,p.polrelid),
  'roles',(select json_agg(r.rolname order by r.rolname) from pg_roles r where r.oid=any(p.polroles))) order by c.relname,p.polname)
  from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='multiplan_recovery' or (n.nspname='public' and p.polname='multiplan_recovery_owned_run_read')),
 'constraints',(select json_agg(json_build_object('table',c.relname,'name',p.conname,'definition',pg_get_constraintdef(p.oid)) order by c.relname,p.conname)
  from pg_constraint p join pg_class c on c.oid=p.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='multiplan_recovery')
);
