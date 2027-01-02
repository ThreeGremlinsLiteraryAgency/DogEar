alter table public.user_reading_history
add column if not exists progress_mode text,
add column if not exists progress_value numeric(12,3),
add column if not exists progress_total integer,
add constraint pg_reading_progress_valid check (
 (progress_mode is null and progress_value is null and progress_total is null)
 or (progress_mode='percent' and progress_value is not null and progress_value between 0 and 100 and progress_total is null)
 or (progress_mode='page' and progress_value is not null and progress_value=trunc(progress_value) and progress_value>=0 and progress_total is not null and progress_total between 1 and 100000 and progress_value<=progress_total)
 or (progress_mode='chapter' and progress_value is not null and progress_value=trunc(progress_value) and progress_value between 0 and 100000 and progress_total is null)
 or (progress_mode='finished' and progress_value is null and progress_total is null)
 );