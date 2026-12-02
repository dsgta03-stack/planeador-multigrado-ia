-- Read-only, metadata only. Run only with separately authorized LAB access.
select json_build_object(
 'server_version',current_setting('server_version'),
 'schema_owner',(select pg_get_userbyid(nspowner) from pg_namespace where nspname='multiplan_recovery'),
 'installer_can_set_owner',pg_has_role(current_user,'multiplan_recovery_owner','SET'),
 'installer_has_create',has_schema_privilege(current_user,'multiplan_recovery','CREATE'),
 'canonical_installed',to_regclass('multiplan_recovery.canonical_contexts') is not null,
 'read_bundle_installed',to_regprocedure('multiplan_recovery.read_bundle(uuid,uuid)') is not null,
 'tables',(select json_agg(json_build_object('name',relname,'owner',pg_get_userbyid(relowner),'rls',relrowsecurity,'forced',relforcerowsecurity))
 from pg_class where relnamespace='multiplan_recovery'::regnamespace and relkind='r'),
 'functions',(select json_agg(json_build_object('name',p.proname,'arguments',pg_get_function_identity_arguments(p.oid),
 'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,'settings',p.proconfig,
 'sha256',encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex'),'acl',p.proacl::text))
 from pg_proc p where p.pronamespace='multiplan_recovery'::regnamespace));
