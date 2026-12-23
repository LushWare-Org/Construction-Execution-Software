alter table public.material_alert_log drop constraint if exists material_alert_log_status_check;
alter table public.material_alert_log add constraint material_alert_log_status_check
  check (status in ('Order soon', 'Delivery late', 'Order now', 'Too late', 'Approval overdue'));
