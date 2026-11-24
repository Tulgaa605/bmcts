-- NEBO BMCTS MySQL — хүснэгтүүд зөвхөн code-оор холбогдоно
CREATE DATABASE IF NOT EXISTS nebo_bmcts
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE nebo_bmcts;

DROP VIEW IF EXISTS bm_report;
DROP VIEW IF EXISTS v_bm_items;
DROP TABLE IF EXISTS bm_loading;
DROP TABLE IF EXISTS bm_inventory;
DROP TABLE IF EXISTS bm_transfers;
DROP TABLE IF EXISTS bm_sales;
DROP TABLE IF EXISTS bm_income;
DROP TABLE IF EXISTS bm_expense;
DROP TABLE IF EXISTS bm_items;
DROP TABLE IF EXISTS itemprice;
DROP TABLE IF EXISTS itemname;

CREATE TABLE IF NOT EXISTS organizations (
  id INT NOT NULL AUTO_INCREMENT,
  register VARCHAR(50) NOT NULL,
  name VARCHAR(255) NOT NULL,
  code VARCHAR(20) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_org_register (register),
  UNIQUE KEY uq_org_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  id INT NOT NULL AUTO_INCREMENT,
  org_code VARCHAR(20) NOT NULL,
  username VARCHAR(100) NOT NULL,
  password VARCHAR(255) NOT NULL,
  full_name VARCHAR(255) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_org (org_code, username),
  CONSTRAINT fk_users_org FOREIGN KEY (org_code) REFERENCES organizations (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Барааны нэр. Holbolt: itemname.code
CREATE TABLE IF NOT EXISTS itemname (
  id INT NOT NULL AUTO_INCREMENT,
  name VARCHAR(255) NOT NULL,
  code VARCHAR(50) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_itemname_name (name),
  UNIQUE KEY uq_itemname_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Барааны үнэ. Holbolt: itemname_code → itemname.code, code = itemprice.code
CREATE TABLE IF NOT EXISTS itemprice (
  id INT NOT NULL AUTO_INCREMENT,
  itemname_code VARCHAR(50) NOT NULL,
  code VARCHAR(50) NOT NULL,
  price DECIMAL(15,2) NOT NULL DEFAULT 0,
  unit VARCHAR(30) NOT NULL DEFAULT 'ш',
  PRIMARY KEY (id),
  UNIQUE KEY uq_itemprice_code (code),
  CONSTRAINT fk_itemprice_name FOREIGN KEY (itemname_code) REFERENCES itemname (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Хаашаа: дүүрэг, сум. Holbolt: code, linked_org_code
CREATE TABLE IF NOT EXISTS bm_destinations (
  id INT NOT NULL AUTO_INCREMENT,
  kind VARCHAR(20) NOT NULL,
  name VARCHAR(255) NOT NULL,
  code VARCHAR(50) NOT NULL,
  linked_org_code VARCHAR(20) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_dest_kind_name (kind, name),
  UNIQUE KEY uq_dest_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Үлдэгдэл. Holbolt: org_code, destination_code, item_code
CREATE TABLE IF NOT EXISTS bm_items (
  id INT NOT NULL AUTO_INCREMENT,
  org_code VARCHAR(20) NOT NULL,
  destination_code VARCHAR(50) NOT NULL,
  item_code VARCHAR(50) NOT NULL,
  initial_qty DECIMAL(15,2) NOT NULL DEFAULT 0,
  current_qty DECIMAL(15,2) NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bm_items_stock (org_code, destination_code, item_code),
  CONSTRAINT fk_items_org FOREIGN KEY (org_code) REFERENCES organizations (code),
  CONSTRAINT fk_items_price FOREIGN KEY (item_code) REFERENCES itemprice (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Орлого. Holbolt: org_code, item_code, dest_code, source_org_code
CREATE TABLE IF NOT EXISTS bm_income (
  id INT NOT NULL AUTO_INCREMENT,
  org_code VARCHAR(20) NOT NULL,
  doc_no VARCHAR(50) NOT NULL,
  doc_date DATE NOT NULL,
  item_code VARCHAR(50) NOT NULL,
  qty DECIMAL(15,2) NOT NULL,
  price DECIMAL(15,2) NOT NULL DEFAULT 0,
  total DECIMAL(15,2) NOT NULL,
  dest_code VARCHAR(50) NULL,
  supplier VARCHAR(255) NULL,
  note VARCHAR(500) NULL,
  created_by INT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  source_destination_code VARCHAR(50) NULL,
  source_org_code VARCHAR(20) NULL,
  source_expense_doc_no VARCHAR(50) NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_income_org FOREIGN KEY (org_code) REFERENCES organizations (code),
  CONSTRAINT fk_income_item FOREIGN KEY (item_code) REFERENCES itemprice (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Зарлага. Holbolt: org_code, item_code, dest_code, dest_org_code
CREATE TABLE IF NOT EXISTS bm_expense (
  id INT NOT NULL AUTO_INCREMENT,
  org_code VARCHAR(20) NOT NULL,
  doc_no VARCHAR(50) NOT NULL,
  doc_date DATE NOT NULL,
  item_code VARCHAR(50) NOT NULL,
  destination_code VARCHAR(50) NULL,
  qty DECIMAL(15,2) NOT NULL,
  price DECIMAL(15,2) NOT NULL DEFAULT 0,
  total DECIMAL(15,2) NOT NULL,
  purpose VARCHAR(255) NULL,
  note VARCHAR(500) NULL,
  created_by INT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  dest_code VARCHAR(50) NULL,
  dest_org_code VARCHAR(20) NULL,
  is_return TINYINT NOT NULL DEFAULT 0,
  source_expense_doc_no VARCHAR(50) NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_expense_org FOREIGN KEY (org_code) REFERENCES organizations (code),
  CONSTRAINT fk_expense_item FOREIGN KEY (item_code) REFERENCES itemprice (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE OR REPLACE VIEW v_bm_items AS
SELECT
  i.id,
  i.org_code,
  i.destination_code,
  p.code,
  n.name,
  p.unit,
  i.initial_qty,
  p.price AS initial_price,
  (
    COALESCE(i.initial_qty, 0)
    + COALESCE((
      SELECT SUM(x.qty) FROM bm_income x
      WHERE x.org_code = i.org_code AND x.item_code = i.item_code
        AND COALESCE(x.dest_code, i.org_code) = i.destination_code
    ), 0)
    + COALESCE((
      SELECT SUM(x.qty) FROM bm_expense x
      WHERE x.org_code = i.org_code AND x.item_code = i.item_code
        AND COALESCE(x.destination_code, i.org_code) = i.destination_code
        AND COALESCE(x.is_return,0)=1
    ), 0)
    - COALESCE((
      SELECT SUM(x.qty) FROM bm_expense x
      WHERE x.org_code = i.org_code AND x.item_code = i.item_code
        AND COALESCE(x.destination_code, i.org_code) = i.destination_code
        AND COALESCE(x.is_return,0)=0
    ), 0)
  ) AS current_qty,
  i.created_at
FROM bm_items i
JOIN itemprice p ON p.code = i.item_code
JOIN itemname n ON n.code = p.itemname_code;

CREATE OR REPLACE VIEW bm_report AS
SELECT
  p.code AS item_code,
  n.name AS item_name,
  p.unit,
  i.org_code,
  i.destination_code,
  i.initial_qty AS c1_too,
  ROUND(i.initial_qty * p.price, 2) AS c1_dun,
  COALESCE((
    SELECT SUM(x.qty) FROM bm_income x
    WHERE x.org_code = i.org_code AND x.item_code = i.item_code
      AND COALESCE(x.dest_code, i.org_code) = i.destination_code
  ), 0) AS or_too,
  COALESCE((
    SELECT SUM(x.total) FROM bm_income x
    WHERE x.org_code = i.org_code AND x.item_code = i.item_code
      AND COALESCE(x.dest_code, i.org_code) = i.destination_code
  ), 0) AS or_dun,
  COALESCE((
    SELECT SUM(x.qty) FROM bm_expense x
    WHERE x.org_code = i.org_code AND x.item_code = i.item_code
      AND COALESCE(x.destination_code, i.org_code) = i.destination_code
      AND COALESCE(x.is_return,0)=0
  ), 0) AS zar_too,
  COALESCE((
    SELECT SUM(x.total) FROM bm_expense x
    WHERE x.org_code = i.org_code AND x.item_code = i.item_code
      AND COALESCE(x.destination_code, i.org_code) = i.destination_code
      AND COALESCE(x.is_return,0)=0
  ), 0) AS zar_dun,
  i.current_qty AS c2_too,
  ROUND(i.current_qty * p.price, 2) AS c2_dun
FROM bm_items i
JOIN itemprice p ON p.code = i.item_code
JOIN itemname n ON n.code = p.itemname_code;

INSERT IGNORE INTO organizations (id, register, name, code) VALUES (1, '1234567', 'Тест байгууллага', '00001');

INSERT IGNORE INTO users (org_code, username, password, full_name)
VALUES ('00001', 'admin', '$2a$10$7IxhwssDyvQY0glaE1pfPuryHZgXht4cEbqaySVh3eZwBPPkriuoS', 'О.Оюунцэцэг');

INSERT IGNORE INTO bm_destinations (kind, name, code, linked_org_code) VALUES
('duureg', 'Баянзүрх', 'DU-BZ', NULL),
('duureg', 'Сүхбаатар', 'DU-SB', NULL),
('duureg', 'Чингэлтэй', 'DU-CH', NULL),
('duureg', 'Хан-Уул', 'DU-HU', NULL),
('duureg', 'Баянгол', 'DU-BG', NULL),
('duureg', 'Сонгинохайрхан', 'DU-SH', NULL),
('duureg', 'Багануур', 'DU-BN', NULL),
('duureg', 'Налайх', 'DU-NL', NULL),
('duureg', 'Багахангай', 'DU-BH', NULL),
('sum', 'Архангай / Цэцэрлэг', 'SU-AR', NULL),
('sum', 'Баянхонгор / Баянхонгор', 'SU-BH', NULL),
('sum', 'Булган / Булган', 'SU-BU', NULL),
('sum', 'Говь-Алтай / Есөнбулаг', 'SU-GA', NULL),
('sum', 'Дорноговь / Сайншанд', 'SU-DG', NULL),
('sum', 'Дорнод / Хэрлэн', 'SU-DO', NULL),
('sum', 'Дундговь / Мандалговь', 'SU-DU', NULL),
('sum', 'Завхан / Улиастай', 'SU-ZA', NULL),
('sum', 'Өвөрхангай / Арвайхээр', 'SU-OV', NULL),
('sum', 'Өмнөговь / Даланзадгад', 'SU-UM', NULL),
('sum', 'Сүхбаатар / Баруун-Урт', 'SU-SU', NULL),
('sum', 'Сэлэнгэ / Сүхбаатар', 'SU-SE', NULL),
('sum', 'Төв / Зуунмод', 'SU-TO', NULL),
('sum', 'Увс / Улаангом', 'SU-UV', NULL),
('sum', 'Ховд / Жаргалант', 'SU-HO', NULL),
('sum', 'Хөвсгөл / Мөрөн', 'SU-HV', NULL),
('sum', 'Хэнтий / Чингис', 'SU-HE', NULL),
('sum', 'Орхон / Баян-Өндөр', 'SU-OR', NULL),
('sum', 'Дархан-Уул / Дархан', 'SU-DA', NULL),
('sum', 'Говьсүмбэр / Сүмбэр', 'SU-GS', NULL);
