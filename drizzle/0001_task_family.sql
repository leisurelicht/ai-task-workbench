CREATE TRIGGER family_preserve_v1 BEFORE UPDATE ON cap_tasks
WHEN (json_type(OLD.doc,'$._family') IS NOT NULL AND json_type(NEW.doc,'$._family') IS NOT 'object')
 OR NEW.parent_id IS NOT json_extract(NEW.doc,'$._family.parent_id')
 OR ((json_extract(OLD.doc,'$.project') IS NOT json_extract(NEW.doc,'$.project')
      OR json_extract(OLD.doc,'$.scope') IS NOT json_extract(NEW.doc,'$.scope'))
     AND (OLD.parent_id IS NOT NULL OR EXISTS(
       SELECT 1 FROM cap_tasks AS child WHERE child.gen=OLD.gen AND child.parent_id=OLD.id)))
BEGIN SELECT RAISE(ABORT,'parent metadata must be preserved'); END;
--> statement-breakpoint
CREATE TRIGGER family_protocol_head BEFORE UPDATE ON cap_head
WHEN substr(NEW.token,1,10)<>'family-v2:'
BEGIN SELECT RAISE(ABORT,'old board writer'); END;
--> statement-breakpoint
ALTER TABLE cap_ideas RENAME TO cap_ideas_v2;
--> statement-breakpoint
CREATE VIEW cap_ideas AS SELECT * FROM cap_ideas_v2;
--> statement-breakpoint
ALTER TABLE cap_start_requests RENAME TO cap_start_requests_v2;
--> statement-breakpoint
CREATE VIEW cap_start_requests AS SELECT * FROM cap_start_requests_v2;
--> statement-breakpoint
CREATE TABLE family_audit (
 gen TEXT NOT NULL, id TEXT NOT NULL, seq INTEGER NOT NULL,
 version TEXT NOT NULL UNIQUE, stamp TEXT NOT NULL, detail TEXT NOT NULL,
 PRIMARY KEY(gen,id,seq)
);
--> statement-breakpoint
CREATE TRIGGER family_audit_insert BEFORE INSERT ON family_audit
WHEN EXISTS(SELECT 1 FROM family_audit WHERE (gen=NEW.gen AND id=NEW.id AND seq=NEW.seq) OR version=NEW.version)
 OR NOT EXISTS(
  SELECT 1 FROM cap_tasks t JOIN cap_head h ON t.gen=h.gen
  WHERE t.id=NEW.id AND t.gen=NEW.gen AND h.stamp=NEW.stamp
    AND NEW.seq=json_extract(t.doc,'$._count') AND NEW.version=json_extract(t.doc,'$._family.version')
    AND NEW.version=json_extract(h.meta,'$._write') AND json_extract(NEW.detail,'$.to') IS t.parent_id
 )
BEGIN SELECT RAISE(ABORT,'invalid family audit'); END;
--> statement-breakpoint
CREATE TRIGGER family_audit_update BEFORE UPDATE ON family_audit
BEGIN SELECT RAISE(ABORT,'immutable family audit'); END;
--> statement-breakpoint
CREATE TRIGGER family_audit_delete BEFORE DELETE ON family_audit
BEGIN SELECT RAISE(ABORT,'immutable family audit'); END;
--> statement-breakpoint
CREATE TRIGGER family_audit_transition AFTER UPDATE OF parent_id ON cap_tasks
WHEN NEW.parent_id IS NOT OLD.parent_id
BEGIN
 INSERT INTO family_audit VALUES(
  NEW.gen,NEW.id,json_extract(NEW.doc,'$._count'),json_extract(NEW.doc,'$._family.version'),
  (SELECT stamp FROM cap_head WHERE gen=NEW.gen),json_object('from',OLD.parent_id,'to',NEW.parent_id)
 );
END;
--> statement-breakpoint
CREATE TRIGGER family_audit_journal BEFORE INSERT ON cap_log
WHEN json_extract(NEW.doc,'$.stage')='任务归属变更'
 AND NOT EXISTS(SELECT 1 FROM family_audit a WHERE a.gen=NEW.gen AND a.id=NEW.id AND a.seq=NEW.seq
  AND a.detail=json_extract(NEW.doc,'$.text') AND a.stamp=json_extract(NEW.doc,'$.time'))
BEGIN SELECT RAISE(ABORT,'missing family audit'); END;
--> statement-breakpoint
ALTER TABLE cap_ops RENAME TO cap_ops_v2;
