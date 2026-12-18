-- KriyaEkspor Indonesia - Production PostgreSQL 16 Row-Level Security (RLS) Blueprint
-- Embedded dev/demo mode runs on SQLite (node:sqlite) with application-layer isolation
-- and SHA-256 hash-chained audit logs. For multi-node production deployment on PostgreSQL 16,
-- apply these RLS policies alongside SET LOCAL app.current_user_id / app.current_role / app.current_workshop_id.

ALTER TABLE hpp_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE hpp_records FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hpp_owner_isolation ON hpp_records;
CREATE POLICY hpp_owner_isolation ON hpp_records
  USING (
    current_setting('app.current_role', true) = 'perajin'
    AND workshop_id = current_setting('app.current_workshop_id', true)
    AND owner_user_id = current_setting('app.current_user_id', true)
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'perajin'
    AND workshop_id = current_setting('app.current_workshop_id', true)
    AND owner_user_id = current_setting('app.current_user_id', true)
  );

ALTER TABLE catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_items FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS catalog_workshop_isolation ON catalog_items;
CREATE POLICY catalog_workshop_isolation ON catalog_items
  FOR SELECT USING (
    (current_setting('app.current_role', true) = 'perajin'
      AND owner_workshop_id = current_setting('app.current_workshop_id', true))
    OR current_setting('app.current_role', true) IN ('eksportir', 'pembeli', 'desainer', 'koperasi')
  );

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS orders_participant_isolation ON orders;
CREATE POLICY orders_participant_isolation ON orders
  FOR SELECT USING (
    current_setting('app.current_role', true) IN ('koperasi', 'dinas')
    OR (current_setting('app.current_role', true) = 'perajin'
      AND (
        workshop_id = current_setting('app.current_workshop_id', true)
        OR EXISTS (
          SELECT 1 FROM po_suborders ps
          WHERE ps.order_id = orders.id
            AND ps.workshop_id = current_setting('app.current_workshop_id', true)
        )
      ))
    OR (current_setting('app.current_role', true) IN ('eksportir', 'pembeli')
      AND buyer_user_id = current_setting('app.current_user_id', true))
    OR (current_setting('app.current_role', true) = 'desainer'
      AND EXISTS (
        SELECT 1 FROM catalog_items ci
        WHERE ci.id = orders.catalog_item_id
          AND ci.designer_user_id = current_setting('app.current_user_id', true)
      ))
  );

-- Audit logs: append-only role permissions (REVOKE UPDATE, DELETE FROM app_user)
REVOKE UPDATE, DELETE ON audit_logs FROM PUBLIC;
