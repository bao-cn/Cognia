CREATE TABLE IF NOT EXISTS sys_team_join_request (
    id bigserial PRIMARY KEY,
    team_id bigint NOT NULL REFERENCES sys_team(id) ON DELETE CASCADE,
    applicant_id bigint NOT NULL REFERENCES sys_user(id) ON DELETE CASCADE,
    reason varchar(300) NOT NULL DEFAULT '',
    status varchar(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','WITHDRAWN')),
    reviewer_id bigint,
    create_time timestamp NOT NULL DEFAULT now(),
    resolved_at timestamp
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_team_join_pending
    ON sys_team_join_request(team_id,applicant_id) WHERE status='PENDING';
CREATE INDEX IF NOT EXISTS idx_team_join_queue ON sys_team_join_request(team_id,status,id);
