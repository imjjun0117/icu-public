alter table instances drop constraint instances_transport_mode_check;
alter table instances alter column transport_mode set default 'NONE';
update instances set transport_mode = 'NONE' where transport_mode = 'HTTP';
alter table instances add constraint instances_transport_mode_check
    check (transport_mode in ('NONE', 'WSS'));
