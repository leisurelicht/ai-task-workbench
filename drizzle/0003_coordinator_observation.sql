-- Owner-coordinator operational observation only; no workflow authority.
CREATE TABLE coordinator_session_snapshot(
  id INTEGER PRIMARY KEY CHECK(id=1),
  seq INTEGER NOT NULL CHECK(seq>0),
  epoch TEXT NOT NULL,
  owner_tag TEXT NOT NULL,
  gen TEXT NOT NULL,
  board_rev TEXT NOT NULL,
  board_stamp TEXT NOT NULL,
  receipt_rev INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  doc TEXT NOT NULL
);
