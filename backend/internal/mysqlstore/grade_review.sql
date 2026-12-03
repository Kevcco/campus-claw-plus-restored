CREATE TABLE IF NOT EXISTS submission_reviews (
 submission_id BIGINT UNSIGNED NOT NULL,
 version BIGINT UNSIGNED NOT NULL,
 teacher_id BIGINT UNSIGNED NOT NULL,
 review JSON NOT NULL,
 PRIMARY KEY(submission_id),
 CONSTRAINT fk_submission_review FOREIGN KEY(submission_id) REFERENCES submissions(id),
 CONSTRAINT fk_submission_reviewer FOREIGN KEY(teacher_id) REFERENCES users(id),
 CONSTRAINT ck_submission_review_version CHECK(version>=2 AND JSON_TYPE(review)='OBJECT')
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS submission_publications (
 submission_id BIGINT UNSIGNED NOT NULL,
 version BIGINT UNSIGNED NOT NULL,
 teacher_id BIGINT UNSIGNED NOT NULL,
 publication JSON NOT NULL,
 PRIMARY KEY(submission_id,version),
 CONSTRAINT fk_submission_publication FOREIGN KEY(submission_id) REFERENCES submissions(id),
 CONSTRAINT fk_submission_publisher FOREIGN KEY(teacher_id) REFERENCES users(id),
 CONSTRAINT ck_submission_publication_version CHECK(version>=2 AND JSON_TYPE(publication)='OBJECT')
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS publication_corrections (
 submission_id BIGINT UNSIGNED NOT NULL,
 publication_version BIGINT UNSIGNED NOT NULL,
 criterion_id BIGINT UNSIGNED NOT NULL,
 version BIGINT UNSIGNED NOT NULL,
 body MEDIUMTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL,
 PRIMARY KEY(submission_id,publication_version,criterion_id),
 CONSTRAINT fk_correction_publication FOREIGN KEY(submission_id,publication_version) REFERENCES submission_publications(submission_id,version),
 CONSTRAINT ck_publication_correction CHECK(version>=1 AND CHAR_LENGTH(body) BETWEEN 1 AND 4000)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS correction_receipts (
 submission_id BIGINT UNSIGNED NOT NULL,
 publication_version BIGINT UNSIGNED NOT NULL,
 criterion_id BIGINT UNSIGNED NOT NULL,
 request_key VARBINARY(64) NOT NULL,
 digest BINARY(32) NOT NULL,
 receipt JSON NOT NULL,
 PRIMARY KEY(submission_id,publication_version,criterion_id,request_key),
 CONSTRAINT fk_correction_receipt FOREIGN KEY(submission_id,publication_version,criterion_id)
 REFERENCES publication_corrections(submission_id,publication_version,criterion_id),
 CONSTRAINT ck_correction_receipt CHECK(JSON_TYPE(receipt)='OBJECT')
) ENGINE=InnoDB;
