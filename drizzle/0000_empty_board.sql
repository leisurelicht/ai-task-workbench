CREATE TABLE cap_gate(id INTEGER PRIMARY KEY CHECK(id=1),mode TEXT NOT NULL CHECK(mode IN ('frozen','loading','sealed','active')),gen TEXT NOT NULL UNIQUE,source TEXT NOT NULL,target TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE cap_head(id INTEGER PRIMARY KEY CHECK(id=1),gen TEXT NOT NULL,rev TEXT NOT NULL,stamp TEXT NOT NULL,meta TEXT NOT NULL,n INTEGER NOT NULL,root TEXT NOT NULL,token TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE cap_tasks(gen TEXT NOT NULL,id TEXT NOT NULL,pos INTEGER NOT NULL,doc TEXT NOT NULL,parent_id TEXT,task_kind TEXT,workflow TEXT,PRIMARY KEY(gen,id),UNIQUE(gen,pos));
--> statement-breakpoint
CREATE TABLE cap_log(gen TEXT NOT NULL,id TEXT NOT NULL,seq INTEGER NOT NULL,doc TEXT NOT NULL,search_key TEXT NOT NULL,PRIMARY KEY(gen,id,seq));
--> statement-breakpoint
CREATE TABLE cap_proof(gen TEXT NOT NULL,pos INTEGER NOT NULL,doc TEXT NOT NULL,PRIMARY KEY(gen,pos));
--> statement-breakpoint
CREATE TABLE cap_ops(op TEXT PRIMARY KEY NOT NULL,digest TEXT NOT NULL,rev TEXT NOT NULL,receipt TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE cap_check(ok INTEGER NOT NULL CHECK(ok=1));
--> statement-breakpoint
CREATE TABLE cap_start_requests (task_id TEXT PRIMARY KEY NOT NULL, requested_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE cap_ideas (
  id TEXT PRIMARY KEY NOT NULL,
  dedup TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  project TEXT NOT NULL,
  agent TEXT NOT NULL,
  value TEXT NOT NULL,
  risk TEXT NOT NULL,
  priority TEXT NOT NULL CHECK (priority IN ('P0','P1','P2')),
  status TEXT NOT NULL CHECK (status IN ('draft','discussion','evaluation','accepted','declined')),
  reason TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  task_id TEXT UNIQUE,
  updated_at TEXT,
  last_operation_id TEXT NOT NULL UNIQUE,
  CHECK ((status = 'accepted') = (task_id IS NOT NULL)),
  CHECK (status NOT IN ('accepted','declined','evaluation') OR length(trim(reason)) > 0)
);
--> statement-breakpoint
CREATE TABLE cap_preferences (id INTEGER PRIMARY KEY CHECK (id = 1), focus TEXT NOT NULL CHECK (focus IN ('personal','work','all')), updated_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE cap_device_status (id INTEGER PRIMARY KEY CHECK (id = 1), payload TEXT NOT NULL, checked_at TEXT NOT NULL);
--> statement-breakpoint
ALTER TABLE cap_ideas ADD COLUMN evidence TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE cap_receipt_clock(id INTEGER PRIMARY KEY CHECK(id=1),rev INTEGER NOT NULL CHECK(rev>=0));
--> statement-breakpoint
CREATE TRIGGER lock_cap_receipt_clock_INSERT BEFORE INSERT ON cap_receipt_clock WHEN NEW.rev<>0 OR EXISTS(SELECT 1 FROM cap_receipt_clock) BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_receipt_clock_DELETE BEFORE DELETE ON cap_receipt_clock WHEN 1 BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_receipt_clock_UPDATE BEFORE UPDATE ON cap_receipt_clock WHEN NEW.rev<>OLD.rev+1 OR NEW.rev<>(SELECT count(*) FROM cap_start_requests) BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_start_requests_UPDATE BEFORE UPDATE ON cap_start_requests WHEN 1 BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_start_requests_DELETE BEFORE DELETE ON cap_start_requests WHEN 1 BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_start_requests_INSERT BEFORE INSERT ON cap_start_requests WHEN EXISTS(SELECT 1 FROM cap_start_requests WHERE task_id=NEW.task_id) BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_receipt_tick AFTER INSERT ON cap_start_requests BEGIN UPDATE cap_receipt_clock SET rev=rev+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_ops_DELETE BEFORE DELETE ON cap_ops WHEN 1 BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_ops_UPDATE BEFORE UPDATE ON cap_ops WHEN 1 BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_log_DELETE BEFORE DELETE ON cap_log WHEN 1 BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_log_UPDATE BEFORE UPDATE ON cap_log WHEN 1 BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_proof_DELETE BEFORE DELETE ON cap_proof WHEN 1 BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_proof_UPDATE BEFORE UPDATE ON cap_proof WHEN 1 BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_gate_DELETE BEFORE DELETE ON cap_gate WHEN 1 BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_head_DELETE BEFORE DELETE ON cap_head WHEN 1 BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_tasks_DELETE BEFORE DELETE ON cap_tasks WHEN 1 BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_unique_cap_log_INSERT BEFORE INSERT ON cap_log WHEN EXISTS(SELECT 1 FROM cap_log WHERE gen=NEW.gen AND id=NEW.id AND seq=NEW.seq) BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_unique_cap_proof_INSERT BEFORE INSERT ON cap_proof WHEN EXISTS(SELECT 1 FROM cap_proof WHERE gen=NEW.gen AND pos=NEW.pos) BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_unique_cap_ops_INSERT BEFORE INSERT ON cap_ops WHEN EXISTS(SELECT 1 FROM cap_ops WHERE op=NEW.op) BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_gate_INSERT BEFORE INSERT ON cap_gate WHEN EXISTS(SELECT 1 FROM cap_gate) BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_head_INSERT BEFORE INSERT ON cap_head WHEN EXISTS(SELECT 1 FROM cap_head) BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_head_UPDATE BEFORE UPDATE ON cap_head WHEN NEW.gen<>OLD.gen OR NEW.stamp<=OLD.stamp OR NEW.rev=OLD.rev OR NEW.n<OLD.n OR NOT EXISTS(SELECT 1 FROM cap_gate WHERE mode='active' AND gen=OLD.gen) BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_gate_UPDATE BEFORE UPDATE ON cap_gate WHEN NOT (
 (OLD.mode='frozen' AND NEW.mode='loading' AND OLD.gen=NEW.gen)
 OR (OLD.mode='loading' AND NEW.mode='sealed' AND OLD.gen=NEW.gen AND OLD.source=NEW.source)
 OR (OLD.mode='sealed' AND NEW.mode='active' AND OLD.gen=NEW.gen AND OLD.source=NEW.source AND OLD.target=NEW.target AND EXISTS(SELECT 1 FROM cap_head WHERE gen=NEW.gen))
 OR (OLD.mode IN ('loading','sealed') AND NEW.mode='frozen' AND OLD.gen<>NEW.gen AND NOT EXISTS(SELECT 1 FROM cap_head))) BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_tasks_INSERT BEFORE INSERT ON cap_tasks WHEN NOT EXISTS(SELECT 1 FROM cap_gate WHERE gen=NEW.gen AND mode IN ('loading','active')) BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_log_INSERT BEFORE INSERT ON cap_log WHEN NOT EXISTS(SELECT 1 FROM cap_gate WHERE gen=NEW.gen AND mode IN ('loading','active')) BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_proof_INSERT BEFORE INSERT ON cap_proof WHEN NOT EXISTS(SELECT 1 FROM cap_gate WHERE gen=NEW.gen AND mode IN ('loading','active')) BEGIN SELECT RAISE(ABORT,'sealed'); END;
--> statement-breakpoint
CREATE TRIGGER lock_cap_tasks_UPDATE BEFORE UPDATE ON cap_tasks WHEN NEW.gen<>OLD.gen OR NEW.id<>OLD.id OR NEW.pos<>OLD.pos OR NOT EXISTS(SELECT 1 FROM cap_gate WHERE mode='active' AND gen=OLD.gen) BEGIN SELECT RAISE(ABORT,'sealed'); END;
