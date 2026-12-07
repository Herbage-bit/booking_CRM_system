USE booking_sys;
GO

-- 分院營收明細（實收：購買減退費），一筆金額異動一列，以 UNION ALL 組成：
--   購買：正數（售價），認列在購買時間 purchased_at
--   退費：負數（售價全額），認列在退費時間 refund_at，不回頭改已經結算的月份
-- 退費一律全額退：usp_refund 只讓一堂都還沒上過的購買退費（50805），所以退費金額就是售價，不另開退費金額欄位。
-- 售價取自 therapy_list.price：系統沒有改價功能，改價是停售舊品項、新增一筆，所以過去的金額不會變。
-- 分院是客戶的所屬分院（client.clinic_visit）：客戶依分院隔離，只能在這間分院購課。
-- 和業績（vw_employee_performance_detail，完課時以單堂價認列）不同，這裡是收款的時間點。
-- 後端以 Python 組 WHERE 再 GROUP BY，例如：
--   WHERE occurred_at >= ? AND occurred_at < ? AND clinic_id = ?
CREATE OR ALTER VIEW dbo.vw_revenue_detail
AS
    -- 購買：正數，認列在購買時間
    SELECT cp.purchased_id, c.clinic_visit AS clinic_id, cl.clinic_name, cp.purchased_list_id, tl.list_name,
           N'purchase' AS revenue_type, cp.purchased_at AS occurred_at, tl.price AS amount
    FROM dbo.client_purchased cp
    JOIN dbo.client c ON c.client_id = cp.client_id
    JOIN dbo.clinic cl ON cl.clinic_id = c.clinic_visit
    JOIN dbo.therapy_list tl ON tl.list_id = cp.purchased_list_id
    UNION ALL
    -- 退費：負數，認列在退費時間（不回頭改已結算的月份）
    SELECT cp.purchased_id, c.clinic_visit, cl.clinic_name, cp.purchased_list_id, tl.list_name,
           N'refund', cp.refund_at, -tl.price
    FROM dbo.client_purchased cp
    JOIN dbo.client c ON c.client_id = cp.client_id
    JOIN dbo.clinic cl ON cl.clinic_id = c.clinic_visit
    JOIN dbo.therapy_list tl ON tl.list_id = cp.purchased_list_id
    WHERE cp.refund_at IS NOT NULL;
GO
