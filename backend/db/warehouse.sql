-- Business data for the synthetic warehouse. All timestamps are local Beijing time.
CREATE TABLE IF NOT EXISTS mart.warehouse (warehouse_code text PRIMARY KEY, warehouse_name text NOT NULL);
CREATE TABLE IF NOT EXISTS mart.product (sku text PRIMARY KEY, product_name text NOT NULL, unit text NOT NULL);
CREATE TABLE IF NOT EXISTS mart.outbound_order (
    order_no text PRIMARY KEY, warehouse_code text NOT NULL REFERENCES mart.warehouse,
    sku text NOT NULL REFERENCES mart.product, demand_qty integer NOT NULL CHECK(demand_qty > 0)
);
CREATE TABLE IF NOT EXISTS mart.stock_snapshot (
    record_id text PRIMARY KEY, warehouse_code text NOT NULL REFERENCES mart.warehouse, sku text NOT NULL REFERENCES mart.product,
    effective_from timestamp NOT NULL, effective_to timestamp NOT NULL, book_qty integer NOT NULL CHECK(book_qty >= 0),
    CHECK(effective_from < effective_to)
);
CREATE TABLE IF NOT EXISTS mart.stock_hold (
    record_id text PRIMARY KEY, warehouse_code text NOT NULL REFERENCES mart.warehouse, sku text NOT NULL REFERENCES mart.product,
    effective_from timestamp NOT NULL, effective_to timestamp NOT NULL, qty integer NOT NULL CHECK(qty > 0),
    kind text NOT NULL CHECK(kind IN ('freeze','reserve')), order_no text REFERENCES mart.outbound_order,
    reason text NOT NULL, CHECK(effective_from < effective_to),
    CHECK((kind='freeze' AND order_no IS NULL) OR (kind='reserve' AND order_no IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS mart.data_coverage (
    record_id text PRIMARY KEY, warehouse_code text NOT NULL REFERENCES mart.warehouse, sku text NOT NULL REFERENCES mart.product,
    feed text NOT NULL CHECK(feed IN ('freeze','reserve')), effective_from timestamp NOT NULL, effective_to timestamp NOT NULL,
    CHECK(effective_from < effective_to)
);
CREATE TABLE IF NOT EXISTS mart.stock_movement (
    movement_id text PRIMARY KEY, warehouse_code text NOT NULL REFERENCES mart.warehouse, sku text NOT NULL REFERENCES mart.product,
    occurred_at timestamp NOT NULL, direction text NOT NULL CHECK(direction IN ('in','out')), qty integer NOT NULL CHECK(qty>0)
);
CREATE TABLE IF NOT EXISTS mart.demo_clock (
    singleton integer PRIMARY KEY CHECK(singleton=1), as_of_time timestamp NOT NULL
);
CREATE INDEX IF NOT EXISTS snapshot_lookup ON mart.stock_snapshot(warehouse_code,sku,effective_from);
CREATE INDEX IF NOT EXISTS hold_lookup ON mart.stock_hold(warehouse_code,sku,effective_from);
CREATE INDEX IF NOT EXISTS coverage_lookup ON mart.data_coverage(warehouse_code,sku,effective_from);
CREATE INDEX IF NOT EXISTS movement_lookup ON mart.stock_movement(occurred_at,warehouse_code);

-- Split each location/SKU timeline only where facts or completeness change.
CREATE OR REPLACE VIEW mart.order_stock_history AS
WITH boundaries AS (
    SELECT warehouse_code,sku,CAST('0001-01-01 00:00' AS timestamp) AS t FROM mart.outbound_order UNION
    SELECT warehouse_code,sku,CAST('9999-12-31 23:59' AS timestamp) FROM mart.outbound_order UNION
    SELECT warehouse_code,sku,effective_from FROM mart.stock_snapshot UNION SELECT warehouse_code,sku,effective_to FROM mart.stock_snapshot UNION
    SELECT warehouse_code,sku,effective_from FROM mart.stock_hold UNION SELECT warehouse_code,sku,effective_to FROM mart.stock_hold UNION
    SELECT warehouse_code,sku,effective_from FROM mart.data_coverage UNION SELECT warehouse_code,sku,effective_to FROM mart.data_coverage
), spans AS (
    SELECT warehouse_code,sku,t AS effective_from,lead(t) OVER(PARTITION BY warehouse_code,sku ORDER BY t) AS effective_to FROM boundaries
), facts AS (
    SELECT p.*,o.order_no,o.demand_qty,
        (SELECT count(*) FROM mart.stock_snapshot s WHERE s.warehouse_code=p.warehouse_code AND s.sku=p.sku AND s.effective_from<=p.effective_from AND p.effective_from<s.effective_to) AS snapshot_count,
        (SELECT max(book_qty) FROM mart.stock_snapshot s WHERE s.warehouse_code=p.warehouse_code AND s.sku=p.sku AND s.effective_from<=p.effective_from AND p.effective_from<s.effective_to) AS gross,
        EXISTS(SELECT 1 FROM mart.data_coverage c WHERE c.warehouse_code=p.warehouse_code AND c.sku=p.sku AND c.effective_from<=p.effective_from AND p.effective_from<c.effective_to AND c.feed='freeze') AS freeze_complete,
        EXISTS(SELECT 1 FROM mart.data_coverage c WHERE c.warehouse_code=p.warehouse_code AND c.sku=p.sku AND c.effective_from<=p.effective_from AND p.effective_from<c.effective_to AND c.feed='reserve') AS reserve_complete,
        coalesce(sum(CASE WHEN h.kind='freeze' THEN h.qty END),0) AS frozen,
        coalesce(sum(CASE WHEN h.kind='reserve' AND h.order_no=o.order_no THEN h.qty END),0) AS own,
        coalesce(sum(CASE WHEN h.kind='reserve' AND h.order_no<>o.order_no THEN h.qty END),0) AS other
    FROM spans p JOIN mart.outbound_order o ON o.warehouse_code=p.warehouse_code AND o.sku=p.sku
    LEFT JOIN mart.stock_hold h ON h.warehouse_code=p.warehouse_code AND h.sku=p.sku AND h.effective_from<=p.effective_from AND p.effective_from<h.effective_to
    WHERE p.effective_to IS NOT NULL GROUP BY p.warehouse_code,p.sku,p.effective_from,p.effective_to,o.order_no,o.demand_qty
), checked AS (
    SELECT *, CASE WHEN snapshot_count>1 OR gross<frozen+own+other THEN 'data_conflict'
                   WHEN snapshot_count=0 OR NOT freeze_complete OR NOT reserve_complete THEN 'data_missing'
                   WHEN gross-frozen-other<demand_qty THEN 'shortage' ELSE 'sufficient' END AS review_status FROM facts
)
SELECT order_no,warehouse_code,sku,effective_from,effective_to,demand_qty,review_status,snapshot_count,freeze_complete,reserve_complete,
       CASE WHEN snapshot_count=1 THEN gross END AS book_qty, CASE WHEN freeze_complete THEN frozen END AS frozen_qty,
       CASE WHEN reserve_complete THEN own END AS own_reserved_qty, CASE WHEN reserve_complete THEN other END AS other_reserved_qty,
       CASE WHEN review_status IN ('shortage','sufficient') THEN gross-frozen-other END AS available_qty,
       CASE WHEN review_status='shortage' THEN demand_qty-(gross-frozen-other) WHEN review_status='sufficient' THEN 0 END AS shortage_qty
FROM checked;

CREATE OR REPLACE VIEW mart.current_order_stock AS
SELECT h.*,c.as_of_time FROM mart.order_stock_history h CROSS JOIN mart.demo_clock c
WHERE h.effective_from<=c.as_of_time AND c.as_of_time<h.effective_to;

CREATE OR REPLACE VIEW mart.order_evidence AS
SELECT o.order_no,h.order_no AS source_order_no,h.record_id,o.warehouse_code,o.sku,h.effective_from,h.effective_to,
       CASE WHEN h.kind='freeze' THEN '冻结' WHEN h.order_no=o.order_no THEN '本单预留' ELSE '其他订单预留' END AS record_type,
       h.qty,CASE WHEN h.order_no=o.order_no THEN 0 ELSE h.qty END AS deduction_qty,h.reason
FROM mart.outbound_order o JOIN mart.stock_hold h ON h.warehouse_code=o.warehouse_code AND h.sku=o.sku
UNION ALL
SELECT o.order_no,NULL,s.record_id,o.warehouse_code,o.sku,s.effective_from,s.effective_to,'账面快照',s.book_qty,NULL,'有效库存快照'
FROM mart.outbound_order o JOIN mart.stock_snapshot s ON s.warehouse_code=o.warehouse_code AND s.sku=o.sku
UNION ALL
SELECT o.order_no,NULL,c.record_id,o.warehouse_code,o.sku,c.effective_from,c.effective_to,'覆盖记录',NULL,NULL,
       CASE WHEN c.feed='freeze' THEN '冻结数据齐全' ELSE '预留数据齐全' END
FROM mart.outbound_order o JOIN mart.data_coverage c ON c.warehouse_code=o.warehouse_code AND c.sku=o.sku;

