-- One independent CAS stream per generation and scope. No changes to task positions.
CREATE TABLE cap_priority (
 gen TEXT NOT NULL,
 scope TEXT NOT NULL CHECK(scope IN ('personal','work')),
 revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision>0),
 ids TEXT NOT NULL CHECK(json_valid(ids) AND json_type(ids)='array'),
 PRIMARY KEY(gen,scope)
);
--> statement-breakpoint
CREATE TRIGGER priority_step BEFORE UPDATE ON cap_priority
WHEN NEW.gen<>OLD.gen OR NEW.scope<>OLD.scope OR NEW.revision<>OLD.revision+1
BEGIN SELECT RAISE(ABORT,'invalid priority revision'); END;
--> statement-breakpoint
CREATE TRIGGER priority_keep BEFORE DELETE ON cap_priority
BEGIN SELECT RAISE(ABORT,'immutable priority stream'); END;
