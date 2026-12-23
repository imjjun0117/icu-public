alter table instances
    add column xlog_enabled boolean not null default false,
    add column xlog_exclusions jsonb not null default '[]'::jsonb,
    add column xlog_keep_errors boolean not null default false;

update instances i set xlog_enabled = true
from projects p where p.project_id = i.project_id and p.xlog_enabled;

drop trigger audit_instances on instances;
create trigger audit_instances after insert or update or delete on instances for each row
    execute function hermes_audit_configuration(
        'project_id','instance_id','display_name','environment','agent_base_url',
        'api_checks_enabled','poll_interval_seconds','enabled','transport_mode',
        'xlog_enabled','xlog_exclusions','xlog_keep_errors');
