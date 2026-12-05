-- ショート動画づくり（shorts-pipeline）の記録。1つの録画につき1つの job を持つ。
-- generation_job_id はサービスの job id。始めている途中は 'pending:<uuid>' の仮押さえが入る
ALTER TABLE takes ADD COLUMN generation_job_id TEXT;
ALTER TABLE takes ADD COLUMN generation_started_at TEXT;
