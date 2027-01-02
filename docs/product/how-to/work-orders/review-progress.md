---
title: "Check work still in progress after 24 hours"
description: "Find an unfinished job at shift change, call the technician and decide when to check again."
personas: ["manager","admin","owner"]
---

# Check work still in progress after 24 hours

You start a repair on Monday at 9 AM. On Tuesday at 9 AM the job still says **In Progress**. Even without a deadline, you can find the repair in **Review follow-ups** on Home and Work Orders.

<GuidePlayer guide="how-review-progress" />

## Review the list at shift change

If Home opens setup, look for **Work order follow-ups** near the top. The notice shows how many jobs need a check and names the first one due. Finish setup, then review the full list.

**1.** Open **Home** or **Work Orders** online. Select **Review follow-ups** even if the notification bell is clear. The list covers the whole shop for owners and admins. Managers see their managed teams. A saved team or status filter does not narrow this list.

**2.** Find **Check progress**. Start with **No check set** and **Check due**. Check every page. A job waiting for a part can show both reasons in the same row.

**3.** Check the machine and the person responsible. If the row says **Unassigned**, [assign a technician](./assign-work-order). Open the job and read the latest notes. If you see **Assigned to you**, record what remains. Otherwise, call the technician and ask what remains, what is blocking work and when to check back.

## Record the next step

### Work continues

Check for breaks and [review the labor timer](./log-labor). Return to the list with Back. Select **Set next check**, choose a future time in the displayed time zone and select **Save check**. The job stays visible. Only owners, admins and managers for the team can see this check. A check does not change the deadline or notify the requestor.

### Work stopped

[Put the job on hold](../field-work/update-work-order-status). If parts are missing, [post the parts update](./wait-for-parts). The job stays in [follow-ups](./review-holds) while either issue remains.

### Work finished

[Complete the work order](../field-work/update-work-order-status) or ask the assigned technician to finish the record. Confirm the status. Completed and cancelled jobs leave the list.

## When a job needs another check

You see **Check progress** 24 hours after the latest start or resume. If you run the shop alone, **Accept & start** starts the clock when you accept online. After an offline acceptance, choose **Start work** separately.

Pausing the labor timer leaves the 24-hour clock running. If the start is missing, the list uses the job creation date and says **start unknown**. Opening the job, editing notes or recording a delivery does not restart the clock.

A future check stays on the list. To reschedule, select **Change next check**. Removing the time makes the job due again. The active page checks for changes every minute while online. These checks send no alerts. Call the shop if work needs urgent attention overnight.
