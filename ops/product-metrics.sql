WITH clean_events AS (
  SELECT name, session_id, day, created_at
  FROM product_events
  WHERE is_qa = 0
),
creation_depth AS (
  SELECT session_id, COUNT(*) AS events_created
  FROM clean_events
  WHERE name = 'event_created'
  GROUP BY session_id
),
continuity AS (
  SELECT
    session_id,
    COUNT(*) AS meaningful_updates,
    COUNT(DISTINCT day) AS active_days,
    julianday(MAX(day)) - julianday(MIN(day)) AS span_days
  FROM clean_events
  WHERE name IN ('status_advanced', 'event_attended')
  GROUP BY session_id
),
funnel AS (
  SELECT
    COUNT(DISTINCT CASE WHEN name = 'visited' THEN session_id END) AS users,
    COUNT(DISTINCT CASE WHEN name = 'event_created' THEN session_id END) AS event_creators,
    COUNT(DISTINCT CASE WHEN name = 'event_updated' THEN session_id END) AS event_editors,
    COUNT(DISTINCT CASE WHEN name = 'status_advanced' THEN session_id END) AS status_users,
    COUNT(DISTINCT CASE WHEN name = 'event_attended' THEN session_id END) AS attendees,
    COUNT(DISTINCT CASE WHEN name = 'reflection_added' THEN session_id END) AS reflection_writers,
    COUNT(DISTINCT CASE WHEN name = 'calendar_imported' THEN session_id END) AS calendar_importers,
    COUNT(DISTINCT CASE WHEN name = 'calendar_exported' THEN session_id END) AS calendar_exporters,
    COUNT(DISTINCT CASE WHEN name = 'project_exported' THEN session_id END) AS project_exporters,
    COUNT(DISTINCT CASE WHEN name = 'project_imported' THEN session_id END) AS project_importers,
    COUNT(DISTINCT CASE WHEN name = 'returned' THEN session_id END) AS returned,
    COUNT(DISTINCT CASE
      WHEN name IN ('status_advanced', 'event_attended')
       AND created_at >= unixepoch() - 604800 THEN session_id
    END) AS active_managers_7d
  FROM clean_events
)
SELECT
  funnel.*,
  (SELECT COUNT(*) FROM creation_depth WHERE events_created >= 5) AS five_event_users,
  (SELECT COUNT(*) FROM continuity WHERE meaningful_updates >= 3) AS three_update_users,
  (SELECT COUNT(*) FROM continuity WHERE active_days >= 3) AS three_day_managers,
  (SELECT COUNT(*) FROM continuity WHERE span_days >= 7) AS managers_spanning_7d
FROM funnel;
