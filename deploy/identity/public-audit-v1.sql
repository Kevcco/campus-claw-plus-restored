-- Local public audit extension. Install offline in the explicitly selected business database.
CREATE TABLE IF NOT EXISTS delivery_audit (
 audit_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 request_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 actor_id BIGINT UNSIGNED NULL, class_id BIGINT UNSIGNED NULL,
 action VARCHAR(64) CHARACTER SET ascii NOT NULL, object_type VARCHAR(32) CHARACTER SET ascii NOT NULL,
 object_id BIGINT UNSIGNED NULL, result ENUM('ok','denied','error') NOT NULL,
 duration_ms BIGINT UNSIGNED NOT NULL, created_at DATETIME(3) NOT NULL,
 KEY ix_delivery_class(class_id,audit_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS delivery_audit_alert (
 request_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 actor_id BIGINT UNSIGNED NULL, class_id BIGINT UNSIGNED NULL,
 action VARCHAR(64) CHARACTER SET ascii NOT NULL, object_type VARCHAR(32) CHARACTER SET ascii NOT NULL,
 object_id BIGINT UNSIGNED NULL, result ENUM('ok','denied','error') NOT NULL,
 duration_ms BIGINT UNSIGNED NOT NULL, created_at DATETIME(3) NOT NULL,
 retries INT UNSIGNED NOT NULL DEFAULT 0, retry_at DATETIME(3) NOT NULL,
 recovered_at DATETIME(3) NULL,
 KEY ix_delivery_pending(recovered_at,retry_at,request_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS delivery_audit_guard (
 id TINYINT UNSIGNED PRIMARY KEY CHECK(id=1)
) ENGINE=InnoDB;
INSERT IGNORE INTO delivery_audit_guard VALUES (1);
