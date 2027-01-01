-- Payment reminders skip a cancelled gig: a line on a Cancelled gig is not reminded as due or overdue.
-- Same function as in 20261110120000_push_events.sql with one more condition; reminders already sent stay.
CREATE OR REPLACE FUNCTION public.send_payment_reminders(p_today date DEFAULT current_date) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_rows int;
BEGIN
  WITH candidates AS (
    SELECT f.id, f.organization_id, f.due_date,
           CASE WHEN f.due_date = p_today THEN 'due' ELSE 'overdue' END AS kind
      FROM public.gig_financials f
      JOIN public.gigs g ON g.id = f.gig_id
     WHERE f.due_date BETWEEN p_today - 7 AND p_today
       AND f.stage IN ('accepted', 'contract_sent', 'contracted', 'invoiced')
       AND g.status <> 'Cancelled'
  ), fresh AS (
    INSERT INTO public.payment_reminders (gig_financial_id, kind, due_date)
    SELECT id, kind, due_date FROM candidates
    ON CONFLICT DO NOTHING
    RETURNING gig_financial_id, kind
  ), counts AS (
    SELECT c.organization_id,
           count(*) FILTER (WHERE fr.kind = 'due') AS due_count,
           count(*) FILTER (WHERE fr.kind = 'overdue') AS overdue_count
      FROM fresh fr
      JOIN candidates c ON c.id = fr.gig_financial_id AND c.kind = fr.kind
     GROUP BY c.organization_id
  )
  INSERT INTO public.notifications (recipient_id, type, payload)
  SELECT m.user_id, 'payment.reminder',
         jsonb_build_object('organization_id', o.id, 'organization_name', o.name,
                            'due_count', c.due_count, 'overdue_count', c.overdue_count)
    FROM counts c
    JOIN public.organizations o ON o.id = c.organization_id
    JOIN public.organization_members m ON m.organization_id = c.organization_id AND m.role = 'Admin'
   WHERE public.push_recipient_active(m.user_id);
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows;
END $$;
