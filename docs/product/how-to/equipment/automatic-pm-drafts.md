---
title: "Set up automatic PM drafts"
description: "Create a draft for review when equipment reaches its preventative maintenance (PM) interval."
lastReviewed: 2026-12-16
personas: ["admin", "owner"]
---

# Set up automatic PM drafts

**For:** Admin, Owner

**Last reviewed:** 2026-12-16

Create a draft for review when equipment reaches its preventative maintenance (PM) interval.

<GuidePlayer guide="maintenance" />

## Choose a service interval

Follow these steps:

1. Open the machine in **Equipment**. Check its PM template and service interval.
2. On **Details**, scroll to **Automatic PM drafts** and select **Set up drafts**.
3. Check the last service date and meter reading. If the machine has no service history, enter the starting values.
4. Add a second limit if needed. For example, enter 90 days for a machine with a 250-hour interval.
5. Select **Enable automatic drafts**.

EquipQR creates one draft when the machine reaches either limit. To suspend the schedule, select **Pause drafts**.

## Review and submit a draft

<GuidePlayer guide="submit-pm" />

To submit a draft, follow these steps:

1. Open **Work Orders**. In **PM drafts ready for review**, find the machine and select **Review PM draft**.
2. Check the title and scope. Confirm that the correct machine and service interval appear.
3. Select **Submit work order**.

The new job has a fresh checklist and no assignee. Assign the work order to a technician.

## Related pages

Continue with these guides:

- [Apply a PM template to equipment](./apply-pm-template-to-equipment)
- [Assign a work order](../work-orders/assign-work-order)
