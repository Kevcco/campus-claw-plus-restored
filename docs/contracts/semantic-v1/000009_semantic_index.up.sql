ALTER TABLE document_chunks ADD UNIQUE KEY uq_semantic_parsed_source(id,document_id,class_id,document_version);
CREATE TABLE IF NOT EXISTS semantic_profiles (
 profile_id BINARY(32) NOT NULL,
 identity_json JSON NOT NULL,
 dimensions SMALLINT UNSIGNED NOT NULL,
 PRIMARY KEY(profile_id),
 CONSTRAINT ck_semantic_profile CHECK(dimensions=4096 AND JSON_TYPE(identity_json)='OBJECT')
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS semantic_source_epochs (
 class_id BIGINT UNSIGNED NOT NULL,
 source_epoch BIGINT UNSIGNED NOT NULL DEFAULT 0,
 PRIMARY KEY(class_id),
 CONSTRAINT fk_semantic_epoch_class FOREIGN KEY(class_id) REFERENCES classes(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS semantic_generations (
 generation_id BINARY(32) NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 profile_id BINARY(32) NOT NULL,
 source_epoch BIGINT UNSIGNED NOT NULL,
 source_digest BINARY(32) NOT NULL,
 source_count INT UNSIGNED NOT NULL,
 state ENUM('staging','complete','failed') NOT NULL,
 created_at DATETIME(3) NOT NULL,
 PRIMARY KEY(generation_id),
 UNIQUE KEY uq_semantic_generation(generation_id,class_id,profile_id),
 CONSTRAINT fk_semantic_generation_class FOREIGN KEY(class_id) REFERENCES semantic_source_epochs(class_id),
 CONSTRAINT fk_semantic_generation_profile FOREIGN KEY(profile_id) REFERENCES semantic_profiles(profile_id),
 CONSTRAINT ck_semantic_generation_count CHECK(source_count<=2147483647)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS semantic_index_heads (
 class_id BIGINT UNSIGNED NOT NULL,
 generation_id BINARY(32) NOT NULL,
 profile_id BINARY(32) NOT NULL,
 PRIMARY KEY(class_id),
 CONSTRAINT fk_semantic_head_generation FOREIGN KEY(generation_id,class_id,profile_id) REFERENCES semantic_generations(generation_id,class_id,profile_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS semantic_index_jobs (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
 class_id BIGINT UNSIGNED NOT NULL,
 created_by BIGINT UNSIGNED NOT NULL,
 profile_id BINARY(32) NOT NULL,
 generation_id BINARY(32) NULL,
 state ENUM('queued','running','succeeded','failed') NOT NULL,
 processed INT UNSIGNED NOT NULL DEFAULT 0,
 source_count INT UNSIGNED NULL,
 execution_epoch BIGINT UNSIGNED NOT NULL DEFAULT 0,
 worker_owner BINARY(16) NULL,
 lease_until DATETIME(3) NULL,
 failure_reason ENUM('model_unavailable','model_timeout','budget_exhausted','billing_unconfirmed','index_changed','source_invalid','worker_interrupted','internal_failure') NULL,
 retry_of BIGINT UNSIGNED NULL,
 active_class BIGINT UNSIGNED GENERATED ALWAYS AS (CASE WHEN state IN ('queued','running') THEN class_id ELSE NULL END) STORED,
 created_at DATETIME(3) NOT NULL,
 updated_at DATETIME(3) NOT NULL,
 PRIMARY KEY(id),
 UNIQUE KEY uq_semantic_job_class(id,class_id,profile_id),
 UNIQUE KEY uq_semantic_active_class(active_class),
 KEY ix_semantic_job_claim(state,lease_until,id),
 CONSTRAINT fk_semantic_job_class FOREIGN KEY(class_id) REFERENCES semantic_source_epochs(class_id),
 CONSTRAINT fk_semantic_job_creator FOREIGN KEY(created_by) REFERENCES users(id),
 CONSTRAINT fk_semantic_job_profile FOREIGN KEY(profile_id) REFERENCES semantic_profiles(profile_id),
 CONSTRAINT fk_semantic_job_generation FOREIGN KEY(generation_id,class_id,profile_id) REFERENCES semantic_generations(generation_id,class_id,profile_id),
 CONSTRAINT fk_semantic_job_retry FOREIGN KEY(retry_of,class_id,profile_id) REFERENCES semantic_index_jobs(id,class_id,profile_id),
 CONSTRAINT ck_semantic_job_progress CHECK(processed<=2147483647 AND (source_count IS NULL OR (source_count<=2147483647 AND processed<=source_count))),
 CONSTRAINT ck_semantic_job_state CHECK(
  (state='queued' AND worker_owner IS NULL AND lease_until IS NULL AND failure_reason IS NULL) OR
  (state='running' AND worker_owner IS NOT NULL AND lease_until IS NOT NULL AND execution_epoch>=1 AND failure_reason IS NULL) OR
  (state='succeeded' AND worker_owner IS NULL AND lease_until IS NULL AND generation_id IS NOT NULL AND source_count IS NOT NULL AND processed=source_count AND failure_reason IS NULL) OR
  (state='failed' AND worker_owner IS NULL AND lease_until IS NULL AND failure_reason IS NOT NULL))
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS semantic_embedding_attempts (
 attempt_id BINARY(16) NOT NULL,
 job_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 profile_id BINARY(32) NOT NULL,
 execution_epoch BIGINT UNSIGNED NOT NULL,
 source_key BINARY(32) NOT NULL,
 input_digest BINARY(32) NOT NULL,
 state ENUM('planned','dispatched','settled','failed') NOT NULL,
 PRIMARY KEY(attempt_id),
 UNIQUE KEY uq_semantic_attempt_source(attempt_id,class_id,profile_id,source_key,input_digest),
 CONSTRAINT fk_semantic_attempt_job FOREIGN KEY(job_id,class_id,profile_id) REFERENCES semantic_index_jobs(id,class_id,profile_id),
 CONSTRAINT ck_semantic_attempt_epoch CHECK(execution_epoch>=1)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS semantic_vector_artifacts (
 class_id BIGINT UNSIGNED NOT NULL,
 profile_id BINARY(32) NOT NULL,
 source_key BINARY(32) NOT NULL,
 input_digest BINARY(32) NOT NULL,
 quote_digest BINARY(32) NOT NULL,
 document_id BIGINT UNSIGNED NOT NULL,
 source_kind ENUM('parsed','ocr') NOT NULL,
 parsed_chunk_id BIGINT UNSIGNED NULL,
 parsed_version INT UNSIGNED NULL,
 ocr_revision INT UNSIGNED NULL,
 ocr_ordinal INT UNSIGNED NULL,
 attempt_id BINARY(16) NOT NULL,
 vector_bytes BLOB NOT NULL,
 vector_digest BINARY(32) NOT NULL,
 PRIMARY KEY(class_id,profile_id,source_key,input_digest),
 CONSTRAINT fk_semantic_artifact_profile FOREIGN KEY(profile_id) REFERENCES semantic_profiles(profile_id),
 CONSTRAINT fk_semantic_artifact_parsed FOREIGN KEY(parsed_chunk_id,document_id,class_id,parsed_version) REFERENCES document_chunks(id,document_id,class_id,document_version),
 CONSTRAINT fk_semantic_artifact_ocr FOREIGN KEY(document_id,class_id,ocr_revision,ocr_ordinal) REFERENCES document_ocr_chunks(document_id,class_id,revision,ordinal),
 CONSTRAINT fk_semantic_artifact_attempt FOREIGN KEY(attempt_id,class_id,profile_id,source_key,input_digest) REFERENCES semantic_embedding_attempts(attempt_id,class_id,profile_id,source_key,input_digest),
 CONSTRAINT ck_semantic_vector_size CHECK(OCTET_LENGTH(vector_bytes)=16384),
 CONSTRAINT ck_semantic_artifact_source CHECK(
  (source_kind='parsed' AND parsed_chunk_id IS NOT NULL AND parsed_version=1 AND parsed_version IS NOT NULL AND ocr_revision IS NULL AND ocr_ordinal IS NULL) OR
  (source_kind='ocr' AND parsed_chunk_id IS NULL AND parsed_version IS NULL AND ocr_revision IS NOT NULL AND ocr_revision>=2 AND ocr_ordinal IS NOT NULL AND ocr_ordinal>=1))
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC;
CREATE TABLE IF NOT EXISTS semantic_generation_items (
 generation_id BINARY(32) NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 profile_id BINARY(32) NOT NULL,
 source_key BINARY(32) NOT NULL,
 input_digest BINARY(32) NOT NULL,
 PRIMARY KEY(generation_id,source_key),
 CONSTRAINT fk_semantic_item_generation FOREIGN KEY(generation_id,class_id,profile_id) REFERENCES semantic_generations(generation_id,class_id,profile_id),
 CONSTRAINT fk_semantic_item_artifact FOREIGN KEY(class_id,profile_id,source_key,input_digest) REFERENCES semantic_vector_artifacts(class_id,profile_id,source_key,input_digest)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS semantic_rebuild_keys (
 user_id BIGINT UNSIGNED NOT NULL,
 class_id BIGINT UNSIGNED NOT NULL,
 idempotency_key VARBINARY(64) NOT NULL,
 payload_digest BINARY(32) NOT NULL,
 profile_id BINARY(32) NOT NULL,
 job_id BIGINT UNSIGNED NOT NULL,
 response_body VARBINARY(512) NOT NULL,
 PRIMARY KEY(user_id,class_id,idempotency_key),
 CONSTRAINT fk_semantic_key_user FOREIGN KEY(user_id) REFERENCES users(id),
 CONSTRAINT fk_semantic_key_job FOREIGN KEY(job_id,class_id,profile_id) REFERENCES semantic_index_jobs(id,class_id,profile_id),
 CONSTRAINT ck_semantic_rebuild_key CHECK(OCTET_LENGTH(idempotency_key) BETWEEN 16 AND 64),
 CONSTRAINT ck_semantic_rebuild_response CHECK(OCTET_LENGTH(response_body) BETWEEN 1 AND 512 AND JSON_VALID(CONVERT(response_body USING utf8mb4)))
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS semantic_query_quota (
 user_id BIGINT UNSIGNED NOT NULL,
 admitted_at DATETIME(3) NOT NULL,
 request_nonce BINARY(16) NOT NULL,
 PRIMARY KEY(user_id,admitted_at,request_nonce),
 CONSTRAINT fk_semantic_quota_user FOREIGN KEY(user_id) REFERENCES users(id)
) ENGINE=InnoDB;
