-- Project archive is reversible visibility only. Original records never move.
CREATE TABLE cap_project_archive (
 gen TEXT NOT NULL, seq INTEGER NOT NULL CHECK(seq>0),
 scope TEXT NOT NULL CHECK(scope IN ('work','personal')), project TEXT NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('archive','restore')),
 stamp TEXT NOT NULL, owner_tag TEXT NOT NULL, members TEXT NOT NULL, preview_hash TEXT NOT NULL,
 PRIMARY KEY(gen,seq)
);
--> statement-breakpoint
CREATE TRIGGER project_archive_immutable_update BEFORE UPDATE ON cap_project_archive BEGIN SELECT RAISE(ABORT,'immutable project archive'); END;
--> statement-breakpoint
CREATE TRIGGER project_archive_immutable_delete BEFORE DELETE ON cap_project_archive BEGIN SELECT RAISE(ABORT,'immutable project archive'); END;
--> statement-breakpoint
CREATE VIEW cap_archived_projects AS
 SELECT a.* FROM cap_project_archive a
 WHERE a.action='archive' AND NOT EXISTS (
 SELECT 1 FROM cap_project_archive b WHERE b.gen=a.gen AND b.scope=a.scope AND b.project=a.project AND b.seq>a.seq);
--> statement-breakpoint
CREATE TABLE cap_archive_preview (
 gen TEXT NOT NULL, scope TEXT NOT NULL, project TEXT NOT NULL, action TEXT NOT NULL,
 owner_tag TEXT NOT NULL, nonce TEXT NOT NULL UNIQUE, expiry INTEGER NOT NULL,
 base_rev TEXT NOT NULL, receipt_rev INTEGER NOT NULL, preview_hash TEXT NOT NULL,
 PRIMARY KEY(gen,scope,project,action,owner_tag)
);
--> statement-breakpoint
CREATE TRIGGER archived_task_insert BEFORE INSERT ON cap_tasks WHEN EXISTS (
 SELECT 1 FROM cap_archived_projects a WHERE a.gen=NEW.gen AND a.project=json_extract(NEW.doc,'$.project')
 AND (json_extract(NEW.doc,'$.scope') IS NULL OR a.scope=json_extract(NEW.doc,'$.scope')))
 BEGIN SELECT RAISE(ABORT,'archived project'); END;
--> statement-breakpoint
CREATE TRIGGER archived_task_update BEFORE UPDATE ON cap_tasks WHEN EXISTS (
 SELECT 1 FROM cap_archived_projects a WHERE a.gen=NEW.gen AND (
 (a.project=json_extract(NEW.doc,'$.project') AND (json_extract(NEW.doc,'$.scope') IS NULL OR a.scope=json_extract(NEW.doc,'$.scope')))
 OR (a.project=json_extract(OLD.doc,'$.project') AND (json_extract(OLD.doc,'$.scope') IS NULL OR a.scope=json_extract(OLD.doc,'$.scope')))))
 BEGIN SELECT RAISE(ABORT,'archived project'); END;
--> statement-breakpoint
CREATE TRIGGER archived_start_insert BEFORE INSERT ON cap_start_requests_v2 WHEN EXISTS (
 SELECT 1 FROM cap_tasks t JOIN cap_archived_projects a ON t.gen=a.gen AND a.project=json_extract(t.doc,'$.project') AND a.scope=json_extract(t.doc,'$.scope') WHERE t.id=NEW.task_id)
 BEGIN SELECT RAISE(ABORT,'archived project'); END;
--> statement-breakpoint
CREATE TRIGGER archived_idea_insert BEFORE INSERT ON cap_ideas_v2 WHEN EXISTS (
 SELECT 1 FROM cap_archived_projects a JOIN cap_head h ON h.gen=a.gen WHERE a.project=NEW.project AND (NEW.scope IS NULL OR a.scope=NEW.scope))
 BEGIN SELECT RAISE(ABORT,'archived project'); END;
--> statement-breakpoint
CREATE TRIGGER archived_idea_update BEFORE UPDATE ON cap_ideas_v2 WHEN EXISTS (
 SELECT 1 FROM cap_archived_projects a JOIN cap_head h ON h.gen=a.gen WHERE
 (a.project=NEW.project AND (NEW.scope IS NULL OR a.scope=NEW.scope)) OR (a.project=OLD.project AND (OLD.scope IS NULL OR a.scope=OLD.scope)))
 BEGIN SELECT RAISE(ABORT,'archived project'); END;
--> statement-breakpoint
-- Once the journal exists, an older writer may not mutate the full graph.
CREATE TRIGGER project_archive_writer_protocol BEFORE UPDATE ON cap_head
WHEN EXISTS(SELECT 1 FROM cap_project_archive WHERE gen=OLD.gen)
 AND substr(NEW.token,1,21)<>'family-v2:archive-v1:'
BEGIN SELECT RAISE(ABORT,'archive-aware writer required'); END;
