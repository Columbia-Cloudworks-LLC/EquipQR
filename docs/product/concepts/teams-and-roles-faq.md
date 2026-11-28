---
title: "Teams and roles FAQ"
description: "Answers to common questions about membership in several teams, team locations, and customer access."
lastReviewed: 2026-07-04
personas: ["all"]
---

# Teams and roles FAQ

**For:** Everyone  
**Last reviewed:** 2026-07-04

This page answers the questions that people ask most often about teams and roles.

## Can a technician belong to several teams?

Yes. Add each internal technician to every team whose equipment the technician services. Keep each customer, whether a Requestor or a Viewer, on exactly one team.

## Can customers see each other's data?

No. EquipQR isolates each team's data. A Requestor on Team A cannot see Team B's equipment or work orders, even when one organization owns both teams.

## Which role applies when an organization admin also belongs to a team?

The organization role takes priority whenever the admin acts at the organization level. Inside a team, the team role decides what the admin sees first in that team's views.

## Who needs the Owner role, and who needs the Admin role?

Keep exactly one Owner for billing and legal actions. Give every other administrator the Admin role. An Admin handles daily work and cannot delete the account.

## When does a team location replace an equipment pin?

A team can store a headquarters address on the team detail page. The team address replaces an equipment pin only when both of the following conditions hold:

- The team turns on **Override equipment location**.
- The equipment still accepts the team address as a fallback.

A saved equipment address or a live GPS capture always takes priority. Either one turns off the team fallback for that piece of equipment.

![The team location editor](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/location-maps/desktop/08-team-location-editor.png)

## Related pages

The following page explains location priority in full:

- [Location sources and maps](./location-sources-and-maps): how EquipQR picks the location that a map shows.
