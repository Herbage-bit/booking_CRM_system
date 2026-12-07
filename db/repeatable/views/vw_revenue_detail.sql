USE booking_sys;
GO

CREATE OR ALTER VIEW vw_revenue_detail 
AS
    -- 購買：正數，認列在購買時間
    SELECT cp.purchased_id, c.clinic_visit AS clinic_id, cp.purchased_list_id,
           N'purchase' AS revenue_type, cp.purchased_at AS occurred_at, tl.price AS amount
    FROM dbo.client_purchased cp
    JOIN dbo.client c ON c.client_id = cp.client_id
    JOIN dbo.therapy_list tl ON tl.list_id = cp.purchased_list_id
    UNION ALL
    -- 退費：負數，認列在退費時間（不回頭改已結算的月份）
    SELECT cp.purchased_id, c.clinic_visit, cp.purchased_list_id,
           N'refund', cp.refund_at, -tl.price
    FROM dbo.client_purchased cp
    JOIN dbo.client c ON c.client_id = cp.client_id
    JOIN dbo.therapy_list tl ON tl.list_id = cp.purchased_list_id
    WHERE cp.refund_at IS NOT NULL;