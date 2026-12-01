-- Durable workflow execution: which instance owns a running execution (lease), a checkpoint after every step so a
-- run interrupted by a restart continues where it stopped, and resume_at for runs that wait (delay / wait steps).
ALTER TABLE workflow_execution ADD COLUMN claimed_by varchar(64);
ALTER TABLE workflow_execution ADD COLUMN resume_count int NOT NULL DEFAULT 0;
ALTER TABLE workflow_execution ADD COLUMN checkpoint text;
ALTER TABLE workflow_execution ADD COLUMN resume_at timestamptz;

-- per-organization fairness: count of RUNNING executions per org is read on every claim
CREATE INDEX idx_execution_running_org ON workflow_execution (org_id) WHERE status = 'RUNNING';
