-- Owner, 30 Nov 2026: the MUSHIN IQ scores a creator on how well they match the search and on their performance
-- (engagement rate); audience authenticity and data freshness are no longer part of the score. Their 25 points move to
-- engagement. Freshness and authenticity are still measured and shown to staff; only the ranking weight changes.
update platform.search_settings set weight_engagement = 40, weight_authenticity = 0, weight_freshness = 0;
