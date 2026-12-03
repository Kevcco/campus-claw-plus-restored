CREATE TABLE IF NOT EXISTS classroom_publication_heads (
 submission_id BIGINT UNSIGNED NOT NULL,
 version BIGINT UNSIGNED NOT NULL,
 published_at DATETIME(3) NULL,
 PRIMARY KEY(submission_id),
 CONSTRAINT fk_classroom_publication_submission FOREIGN KEY(submission_id) REFERENCES submissions(id),
 CONSTRAINT ck_classroom_publication_version CHECK(version>=2)
) ENGINE=InnoDB;

INSERT INTO classroom_publication_heads(submission_id,version,published_at)
SELECT p.submission_id,MAX(p.version),NULL FROM submission_publications p
WHERE NOT EXISTS(SELECT 1 FROM classroom_publication_heads h WHERE h.submission_id=p.submission_id)
GROUP BY p.submission_id;
