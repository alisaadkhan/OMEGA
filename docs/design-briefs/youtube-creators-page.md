# YouTube Creators page: design brief

Replaces **Live Scans** in the staff console (requested 6 Dec). It shows every YouTube channel MUSHIN holds and where
each one is on YouTube's data clock, who refreshed it, and what failed and why.

## Why this page exists: the YouTube data clock

YouTube's API rules let MUSHIN keep data from their API for **at most 30 days**. MUSHIN works to this clock:

| Day since the channel was last read | State | What happens |
|---|---|---|
| 0–19 | **Fresh** | Nothing to do. |
| 20–26 | **Due for refresh** | The automatic refresh picks it up (oldest first). |
| 27–29 | **Approaching the limit** | Warning: data is cleared in 1–3 days unless refreshed. |
| 30+ | **Cleared** | Its YouTube data (numbers, bio, photo) was removed; the channel stays out of search until it is read again. |

A **successful** refresh (by a customer, staff or the automatic job) restarts the clock at day 0. A **failed** refresh
leaves the clock running and is retried the next day.

> Important today: the live site has **no background worker**, so the automatic refresh does not run on live. Channels
> only refresh there when someone presses Refresh. Building this page includes moving the daily YouTube refresh into the
> daily job the live site already runs, so the clock is kept without a worker.

## 1. Header

Title "YouTube Creators", sub-line "Every YouTube channel and its 30-day data clock.", a **Synced every 30 s** chip.

## 2. Summary cards (click one to filter the list)

| Card | Number |
|---|---|
| Fresh | channels on day 0–19 |
| Due for refresh | day 20–26 |
| Approaching the limit | day 27–29 (amber) |
| Failing | last refresh attempt failed (red) |
| Cleared | data cleared at day 30, waiting for a new read |
| Refreshed today | successful refreshes in the last 24 h, and by whom (customers / staff / automatic) |

## 3. Filters

State (as the cards) · In customer search / not · Search by channel name or @handle · Sort: closest to the limit
first (default), most subscribers, recently refreshed.

## 4. Channel list (one row per channel)

| Column | Shows |
|---|---|
| Channel | photo, name, @handle, subscribers |
| Clock | a bar from day 0 to 30 with today's position; text "Day 23 of 30 · clears on 9 Dec" |
| State | Fresh / Due / Approaching / Failing / Cleared chip |
| Last refresh | date, result (OK / failed), **who asked**: a customer account (name, person's email to staff), a staff member, or "Automatic" |
| Next action | "Automatic refresh tomorrow", "Clears in 2 days", or the failure reason |
| Actions | **Refresh now** (Admin/CEO; uses the free YouTube API quota) · **Open** (details) |

## 5. Channel details (side panel)

- Clock with the exact dates: last read, refresh due, data clears.
- **Refresh history:** every attempt, newest first: when, who asked (customer / staff / automatic), result, and for a
  failure the reason in plain words: channel not found, channel private or removed, YouTube quota used up for today
  (resets at midnight Pacific time), API key not set, network error.
- Credits charged to the customer for their refresh, and whether they were returned after a failure.
- Link to the creator in Creator Checks.

## 6. Quota strip

YouTube quota units used today, and when the quota resets (midnight Pacific). Same numbers as the Overview's YouTube
card.

## 7. States

Loading skeleton · error with Retry · empty ("No YouTube channels match") · YouTube access off ("YouTube refreshes are
switched off on this server" with what to set).

## What happens to the old Live Scans content

Live Scans showed customer "Find new creators" runs, uploads and refreshes. Your call: keep it as a second tab on this
page ("All scans"), or move it into the Overview. The data behind it is unchanged.
