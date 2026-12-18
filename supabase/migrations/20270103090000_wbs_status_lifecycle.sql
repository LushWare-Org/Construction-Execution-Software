alter table public.wbs_nodes drop constraint if exists wbs_nodes_status_check;
update public.wbs_nodes set status = 'Completed' where status = 'Complete';
alter table public.wbs_nodes add constraint wbs_nodes_status_check check (status in ('Not started', 'In progress', 'On hold', 'Completed', 'Cancelled'));
