-- The server's tests (SODELI_TEST_DSN) run against this database, never against sodeli.
CREATE DATABASE IF NOT EXISTS sodeli_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
GRANT ALL PRIVILEGES ON sodeli_test.* TO 'sodeli'@'%';
